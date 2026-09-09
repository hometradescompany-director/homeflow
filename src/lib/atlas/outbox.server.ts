/**
 * The Atlas outbox. Server-only.
 *
 * Home Flow writes its own event log first — that log is the product's memory
 * and does not depend on Atlas existing. Delivery is a separate, durable
 * concern: each event is queued once, keyed by its local event id, and Atlas
 * de-duplicates on that key. A queued event body is immutable in the database,
 * so a retry can never quietly send something different from what happened.
 */
import type { SupabaseClient } from "@supabase/supabase-js";

import { publishEvent } from "./client.server";
import { buildEventRequest } from "./adapters";
import { ATLAS_CONTRACTS } from "./contracts";
import { classifyGuardProblems, guardDraft } from "./guard";
import { atlasLog } from "./log.server";
import { optionalSubjectRef, scrubForAtlas, subjectRef } from "./subject-ref.server";
import { validateOutboundEvent } from "./validate.server";


export type OutboxEntry = {
  eventId: string;
  propertyId: string;
  subjectEntityType: string;
  subjectEntityId: string | null;
  /** The parent's own kind. A room hangs off a twin_element; a room hangs off a property. */
  parentEntityType?: string | null;
  parentEntityId?: string | null;
  eventName: string;
  payload: Record<string, unknown>;
  occurredAt: string;
  confidence: number;
};

const MAX_ATTEMPTS = 6;
const BASE_BACKOFF_SECONDS = 30;

/** Exponential backoff, so a long Atlas outage does not become a hot loop. */
export function nextAttemptAt(attempts: number, now = new Date()): string {
  const seconds = BASE_BACKOFF_SECONDS * Math.pow(2, Math.max(0, attempts - 1));
  return new Date(now.getTime() + Math.min(seconds, 3600) * 1000).toISOString();
}

export async function enqueue(client: SupabaseClient, entries: OutboxEntry[]) {
  if (entries.length === 0) return { queued: 0 };

  /**
   * The guard runs before the insert, not just before the send: a payload that
   * could never leave safely should never occupy a queue row either.
   *
   * What is checked is the *scrubbed projection* — the shape that would depart.
   * A queued row legitimately holds raw local ids, because Home Flow's own
   * timeline is written first and masking happens on the way out; the parent
   * id is one of those, and `toAtlasEvent` turns it into `parent_ref`.
   */
  const refused: { entry: OutboxEntry; problems: string[] }[] = [];
  const safe = entries.filter((entry) => {
    const projection = (scrubForAtlas(entry.payload ?? {}) as Record<string, unknown>) ?? {};
    delete projection["parent_entity_id"];
    const draft = guardDraft("event", projection);
    if (draft.ok) return true;
    refused.push({ entry, problems: draft.problems });
    return false;
  });
  for (const { entry, problems } of refused) {
    atlasLog({
      level: "warn",
      action: "event.enqueue",
      entityType: entry.subjectEntityType,
      reasonCode: classifyGuardProblems(problems),
      problems,
    });
  }
  if (safe.length === 0) return { queued: 0, refused: refused.length };

  const rows = safe.map((entry) => ({
    event_id: entry.eventId,
    property_id: entry.propertyId,
    subject_entity_type: entry.subjectEntityType,
    subject_entity_id: entry.subjectEntityId,
    event_name: entry.eventName,
    occurred_at: entry.occurredAt,
    payload: {
      ...entry.payload,
      parent_entity_id: entry.parentEntityId ?? null,
      parent_entity_type: entry.parentEntityId ? (entry.parentEntityType ?? null) : null,
      confidence: entry.confidence,
    },
    contract_version: ATLAS_CONTRACTS.event,
    status: "pending",
  }));

  const { error } = await client.from("atlas_outbox").insert(rows);
  // A duplicate event id means it is already queued; that is the point of the key.
  if (error && !/duplicate key/i.test(error.message)) {
    throw new Error(`Could not queue for Atlas: ${error.message}`);
  }
  return { queued: rows.length, ...(refused.length > 0 ? { refused: refused.length } : {}) };
}

type QueuedRow = {
  id: string;
  event_id: string;
  property_id: string;
  subject_entity_type: string;
  subject_entity_id: string | null;
  event_name: string;
  occurred_at: string;
  payload: Record<string, unknown>;
  source_sequence: number;
  attempts: number;
};

/**
 * The parent's kind, preserved rather than assumed. Older rows carry no kind,
 * so fall back on what the id itself proves: the property id means `property`,
 * anything else is an element inside it.
 */
function parentEntityType(row: QueuedRow, parentId: string, stored: unknown): string {
  if (typeof stored === "string" && stored.length > 0) return stored;
  return parentId === row.property_id ? "property" : "twin_element";
}

/**
 * Map a queued row onto atlas-event/v1, masking every subject on the way out.
 *
 * Atlas's envelope carries the event identity and nothing about Home Flow's
 * own semantics, so the subject kind, the parent reference and Home Flow's
 * confidence travel inside `payload` — the one place the contract leaves to
 * the consumer. Nothing is invented on the envelope to hold them.
 */
export function toAtlasEvent(row: QueuedRow, atlasEntityId: string | null = null) {
  const {
    parent_entity_id: parentId,
    parent_entity_type: parentType,
    confidence,
    ...rest
  } = row.payload ?? {};

  const parentRef =
    typeof parentId === "string" && parentId.length > 0
      ? optionalSubjectRef(parentEntityType(row, parentId, parentType), parentId)
      : null;

  return buildEventRequest({
    eventId: row.event_id,
    name: row.event_name,
    occurredAt: row.occurred_at,
    subjectRef: subjectRef(row.subject_entity_type, row.subject_entity_id ?? row.property_id),
    atlasEntityId,
    sourceSequence: Number(row.source_sequence ?? 0),
    payload: {
      ...((scrubForAtlas(rest) as Record<string, unknown>) ?? {}),
      subject_entity_type: row.subject_entity_type,
      parent_ref: parentRef,
      parent_entity_type:
        typeof parentId === "string" && parentId.length > 0
          ? parentEntityType(row, parentId, parentType)
          : null,
      confidence: typeof confidence === "number" ? confidence : 1,
    },
  });
}


/**
 * Deliver what is due, oldest first. Returns a summary rather than throwing:
 * the drain is a background concern and its failures are data, not crashes.
 */
export async function drainOutbox(client: SupabaseClient, limit = 50) {
  const due = await client
    .from("atlas_outbox")
    .select(
      "id, event_id, property_id, subject_entity_type, subject_entity_id, event_name, occurred_at, payload, source_sequence, attempts",
    )
    .eq("status", "pending")
    .lte("next_attempt_at", new Date().toISOString())
    .order("source_sequence", { ascending: true })
    .limit(limit);
  if (due.error) throw new Error(`Could not read the Atlas queue: ${due.error.message}`);

  const rows = (due.data ?? []) as QueuedRow[];
  if (rows.length === 0) return { attempted: 0, synced: 0, failed: 0, deferred: 0 };

  // Contract and privacy gate. A row that cannot be represented safely is
  // parked as failed and never sent; the local event stays untouched.
  const sendable: QueuedRow[] = [];
  const rejected: { row: QueuedRow; problems: string[] }[] = [];
  const built = new Map<string, ReturnType<typeof toAtlasEvent>>();
  for (const row of rows) {
    const event = toAtlasEvent(row);
    const check = validateOutboundEvent(event);
    if (check.ok) {
      built.set(row.id, event);
      sendable.push(row);
    } else {
      rejected.push({ row, problems: check.problems });
    }
  }

  for (const { row, problems } of rejected) {
    await client
      .from("atlas_outbox")
      .update({
        status: "failed",
        attempts: row.attempts + 1,
        last_error: `Refused by contract validation: ${problems.join("; ")}`,
      })
      .eq("id", row.id);
  }

  if (sendable.length === 0) {
    return { attempted: rows.length, synced: 0, failed: rejected.length, deferred: 0, rejected: rejected.length };
  }

  // One event per POST: that is the contract. At-least-once delivery is
  // unaffected — Atlas de-duplicates on the same local event id, so a row that
  // is sent twice lands once and reports itself a duplicate.
  let synced = 0;
  let failed = rejected.length;
  let deferred = 0;
  let lastError: string | null = null;

  for (const row of sendable) {
    const result = await publishEvent(built.get(row.id)!);

    if (result.ok) {
      synced += 1;
      await client
        .from("atlas_outbox")
        .update({ status: "synced", attempts: row.attempts + 1, last_error: null })
        .eq("id", row.id);
      continue;
    }

    lastError = result.error;
    const attempts = row.attempts + 1;
    const giveUp = !result.retryable || attempts >= MAX_ATTEMPTS;
    if (giveUp) failed += 1;
    else deferred += 1;
    await client
      .from("atlas_outbox")
      .update({
        status: giveUp ? "failed" : "pending",
        attempts,
        last_error: result.error,
        next_attempt_at: nextAttemptAt(attempts),
      })
      .eq("id", row.id);
  }

  return {
    attempted: rows.length,
    synced,
    failed,
    deferred,
    rejected: rejected.length,
    ...(lastError ? { error: lastError } : {}),
  };
}


/** What the operator needs to know without reading the table by hand. */
export async function outboxHealth(client: SupabaseClient) {
  const { data, error } = await client.from("atlas_outbox").select("status, attempts, last_error");
  if (error) throw new Error(`Could not read the Atlas queue: ${error.message}`);
  const rows = (data ?? []) as { status: string; attempts: number; last_error: string | null }[];
  const counts: Record<string, number> = {};
  for (const row of rows) counts[row.status] = (counts[row.status] ?? 0) + 1;
  return {
    total: rows.length,
    counts,
    lastError: rows.find((row) => row.last_error)?.last_error ?? null,
  };
}