/**
 * Outbound: Home Flow → Atlas. Server-only.
 *
 * The queue is the *existing* `atlas_outbox`; this file adds the webhook
 * transport and the shared envelope to it rather than standing up a second
 * queue with its own retry rules. Rows written here carry
 * `transport = 'atlas_webhook'`; the older gateway rows are untouched and the
 * two drains never read one another's work.
 *
 * The customer's workflow never waits on Atlas: recording is a write, delivery
 * is a separate pass, and an unreachable Atlas leaves rows pending.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { randomUUID } from "crypto";

import { atlasLog } from "../atlas/log.server";
import { optionalSubjectRef } from "../atlas/subject-ref.server";
import { outboundAtlasSigningSecret } from "../webhooks/secrets";
import { OUTBOUND_TRANSPORT, atlasWebhookUrl } from "./config";
import {
  ENVELOPE_VERSION,
  EnvelopeSchema,
  HOMEFLOW_SOURCE,
  ATLAS_SOURCE,
  forbiddenDataPaths,
  type IntegrationEnvelope,
  type OutboundEventType,
  type Purpose,
} from "./envelope";
import { ET_HEADERS, SIGNATURE_VERSION, newDeliveryId, signDelivery } from "./signature.server";

export const MAX_DELIVERY_ATTEMPTS = 6;
const BASE_BACKOFF_SECONDS = 30;
const TIMEOUT_MS = 8000;

/** Bounded exponential backoff with jitter, so a recovery is not a thundering herd. */
export function nextAttemptAtJittered(attempts: number, now = new Date(), random = Math.random): string {
  const base = BASE_BACKOFF_SECONDS * Math.pow(2, Math.max(0, attempts - 1));
  const capped = Math.min(base, 3600);
  const jitter = capped * 0.2 * (random() * 2 - 1);
  return new Date(now.getTime() + Math.max(5, capped + jitter) * 1000).toISOString();
}

export type OutboundRecordInput = {
  eventType: OutboundEventType;
  /** Home Flow's own subject, masked here — never sent raw. */
  subjectType: string | null;
  subjectId?: string | null;
  /** Kept locally for joins and health, never placed in the envelope. */
  propertyId?: string | null;
  purpose: Purpose;
  correlationId?: string;
  causationId?: string | null;
  actorRef?: string | null;
  workspaceRef?: string | null;
  customerAuthored?: boolean;
  scopes?: string[];
  data?: Record<string, unknown>;
  occurredAt?: string;
  basis?: string;
};

export type OutboundRecordResult =
  | { ok: true; eventId: string; correlationId: string; idempotencyKey: string; duplicate: boolean }
  | { ok: false; reason: "privacy" | "invalid"; problems: string[] };

/** Build the envelope for an event Home Flow owns. Pure apart from masking. */
export function buildOutboundEnvelope(input: OutboundRecordInput, eventId = randomUUID()): IntegrationEnvelope {
  const occurredAt = input.occurredAt ?? new Date().toISOString();
  const correlationId = input.correlationId ?? eventId;
  return EnvelopeSchema.parse({
    event_id: eventId,
    event_type: input.eventType,
    event_version: ENVELOPE_VERSION,
    occurred_at: occurredAt,
    source: HOMEFLOW_SOURCE,
    destination: ATLAS_SOURCE,
    subject_type: input.subjectType ?? null,
    subject_id: input.subjectType ? optionalSubjectRef(input.subjectType, input.subjectId ?? null) : null,
    correlation_id: correlationId,
    causation_id: input.causationId ?? null,
    idempotency_key: `${HOMEFLOW_SOURCE}:${input.eventType}:${eventId}`,
    actor_ref: input.actorRef ?? null,
    workspace_ref: input.workspaceRef ?? null,
    purpose: input.purpose,
    permission_context: {
      scopes: input.scopes ?? [],
      actor_role: null,
      customer_authored: input.customerAuthored ?? false,
    },
    provenance: {
      origin: HOMEFLOW_SOURCE,
      recorded_at: occurredAt,
      ...(input.basis ? { basis: input.basis } : {}),
      contract: `integration-envelope/v${ENVELOPE_VERSION}`,
    },
    data: input.data ?? {},
  });
}

/**
 * Record an outbound event durably. Called in the same code path as the domain
 * mutation it describes, so the two land together or the caller sees the error.
 */
export async function recordOutboundEvent(
  client: SupabaseClient,
  input: OutboundRecordInput,
): Promise<OutboundRecordResult> {
  let envelope: IntegrationEnvelope;
  try {
    envelope = buildOutboundEnvelope(input);
  } catch (cause) {
    return { ok: false, reason: "invalid", problems: [cause instanceof Error ? cause.message : String(cause)] };
  }

  const leaks = forbiddenDataPaths(envelope.data);
  if (leaks.length > 0) {
    atlasLog({
      level: "warn",
      action: "integration.outbound.refused",
      entityType: input.subjectType ?? undefined,
      reasonCode: "privacy",
      problems: leaks,
    });
    return { ok: false, reason: "privacy", problems: leaks };
  }

  const { error } = await client.from("atlas_outbox").insert({
    event_id: envelope.event_id,
    property_id: input.propertyId ?? null,
    subject_entity_type: input.subjectType ?? "integration",
    subject_entity_id: input.subjectId ?? null,
    event_name: envelope.event_type,
    occurred_at: envelope.occurred_at,
    payload: envelope.data,
    transport: OUTBOUND_TRANSPORT,
    event_type: envelope.event_type,
    event_version: envelope.event_version,
    destination: envelope.destination,
    correlation_id: envelope.correlation_id,
    causation_id: envelope.causation_id,
    idempotency_key: envelope.idempotency_key,
    purpose: envelope.purpose,
    subject_ref: envelope.subject_id,
    envelope,
    contract_version: `integration-envelope/v${ENVELOPE_VERSION}`,
    status: "pending",
  });

  if (error) {
    // An existing idempotency key means this event is already recorded, which
    // is the point of the key — not a failure the customer should ever see.
    if (/duplicate key/i.test(error.message)) {
      return {
        ok: true,
        eventId: envelope.event_id,
        correlationId: envelope.correlation_id,
        idempotencyKey: envelope.idempotency_key,
        duplicate: true,
      };
    }
    throw new Error(`Could not record the outbound Atlas event: ${error.message}`);
  }

  return {
    ok: true,
    eventId: envelope.event_id,
    correlationId: envelope.correlation_id,
    idempotencyKey: envelope.idempotency_key,
    duplicate: false,
  };
}

export type DeliveryClassification =
  | "accepted"
  | "duplicate"
  | "invalid"
  | "unauthorized"
  | "conflict"
  | "retryable"
  | "unconfigured";

/** Atlas's HTTP reply, read as a decision rather than a number. */
export function classifyResponse(status: number): { classification: DeliveryClassification; retryable: boolean } {
  if (status === 202) return { classification: "accepted", retryable: false };
  if (status === 200) return { classification: "duplicate", retryable: false };
  if (status === 400 || status === 422) return { classification: "invalid", retryable: false };
  if (status === 401 || status === 403) return { classification: "unauthorized", retryable: false };
  if (status === 409) return { classification: "conflict", retryable: false };
  if (status === 429 || status >= 500) return { classification: "retryable", retryable: true };
  return { classification: "invalid", retryable: false };
}

type QueuedWebhookRow = {
  id: string;
  event_id: string;
  event_type: string;
  correlation_id: string | null;
  envelope: IntegrationEnvelope;
  attempts: number;
};

async function recordAttempt(
  client: SupabaseClient,
  row: QueuedWebhookRow,
  attempt: number,
  deliveryId: string,
  classification: DeliveryClassification,
  responseStatus: number | null,
  detail: string | null,
) {
  await client.from("integration_delivery_attempts").insert({
    outbox_id: row.id,
    direction: "outbound",
    attempt,
    delivery_id: deliveryId,
    event_type: row.event_type,
    correlation_id: row.correlation_id,
    response_status: responseStatus,
    classification,
    detail,
  });
}

/** POST one signed envelope. Failure is a value; Atlas is allowed to be down. */
export async function deliverEnvelope(
  envelope: IntegrationEnvelope,
  env: Record<string, string | undefined> = process.env,
): Promise<{ deliveryId: string; status: number | null; classification: DeliveryClassification; detail: string | null }> {
  const url = atlasWebhookUrl(env);
  const secret = outboundAtlasSigningSecret(env);
  const deliveryId = newDeliveryId();
  if (!url || !secret) {
    return {
      deliveryId,
      status: null,
      classification: "unconfigured",
      detail: !url ? "ATLAS_WEBHOOK_URL is not set" : "HOMEFLOW_TO_ATLAS_WEBHOOK_SECRET is not set",
    };
  }

  const rawBody = JSON.stringify(envelope);
  const timestamp = String(Math.floor(Date.now() / 1000));
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const response = await fetch(url, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        [ET_HEADERS.deliveryId]: deliveryId,
        [ET_HEADERS.timestamp]: timestamp,
        [ET_HEADERS.eventType]: envelope.event_type,
        [ET_HEADERS.signatureVersion]: SIGNATURE_VERSION,
        [ET_HEADERS.signature]: signDelivery({ secret, timestamp, deliveryId, rawBody }),
      },
      body: rawBody,
      signal: controller.signal,
    });
    const { classification } = classifyResponse(response.status);
    const detail = classification === "accepted" || classification === "duplicate"
      ? null
      : (await response.text().catch(() => "")).slice(0, 400) || response.statusText;
    return { deliveryId, status: response.status, classification, detail };
  } catch (cause) {
    return {
      deliveryId,
      status: null,
      classification: "retryable",
      detail: cause instanceof Error ? cause.message : "Atlas delivery failed",
    };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Deliver what is due. Returns counts rather than throwing: a drain failure is
 * data for the health panel, not an interruption to anyone's day.
 */
export async function deliverPendingOutbound(client: SupabaseClient, limit = 25) {
  const due = await client
    .from("atlas_outbox")
    .select("id, event_id, event_type, correlation_id, envelope, attempts")
    .eq("transport", OUTBOUND_TRANSPORT)
    .eq("status", "pending")
    .lte("next_attempt_at", new Date().toISOString())
    .order("source_sequence", { ascending: true })
    .limit(limit);
  if (due.error) throw new Error(`Could not read the outbound queue: ${due.error.message}`);

  const rows = (due.data ?? []) as QueuedWebhookRow[];
  const summary = { attempted: 0, accepted: 0, duplicate: 0, deferred: 0, deadLettered: 0, unconfigured: 0 };
  if (rows.length === 0) return summary;

  for (const row of rows) {
    const attempt = row.attempts + 1;
    const result = await deliverEnvelope(row.envelope);

    if (result.classification === "unconfigured") {
      // Nothing was sent, so nothing is spent: the row stays exactly as it was.
      summary.unconfigured += 1;
      atlasLog({
        level: "warn",
        action: "integration.outbound.unconfigured",
        reasonCode: "unconfigured",
        recordId: row.event_id,
        detail: result.detail ?? undefined,
      });
      continue;
    }

    summary.attempted += 1;
    await recordAttempt(
      client,
      row,
      attempt,
      result.deliveryId,
      result.classification,
      result.status,
      result.detail,
    );

    const accepted = result.classification === "accepted" || result.classification === "duplicate";
    if (accepted) {
      if (result.classification === "duplicate") summary.duplicate += 1;
      else summary.accepted += 1;
      await client
        .from("atlas_outbox")
        .update({ status: "synced", attempts: attempt, last_error: null })
        .eq("id", row.id);
      continue;
    }

    const retryable = result.classification === "retryable";
    const exhausted = !retryable || attempt >= MAX_DELIVERY_ATTEMPTS;
    if (exhausted) {
      summary.deadLettered += 1;
      await client
        .from("atlas_outbox")
        .update({
          status: "dead_letter",
          attempts: attempt,
          last_error: `${result.classification}: ${result.detail ?? "no detail"}`,
        })
        .eq("id", row.id);
      atlasLog({
        level: "warn",
        action: "integration.outbound.dead_letter",
        reasonCode: result.classification === "unauthorized" ? "rejected" : "unknown",
        recordId: row.event_id,
        detail: result.classification,
      });
    } else {
      summary.deferred += 1;
      await client
        .from("atlas_outbox")
        .update({
          status: "pending",
          attempts: attempt,
          last_error: `${result.classification}: ${result.detail ?? "no detail"}`,
          next_attempt_at: nextAttemptAtJittered(attempt),
        })
        .eq("id", row.id);
    }
  }

  return summary;
}

/**
 * Authorised replay. The envelope is immutable, so a replay re-sends exactly
 * what happened; only the delivery counters move.
 */
export async function replayOutbound(client: SupabaseClient, outboxId: string) {
  const found = await client
    .from("atlas_outbox")
    .select("id, event_id, event_type, correlation_id, envelope, attempts, transport")
    .eq("id", outboxId)
    .maybeSingle();
  if (found.error) throw new Error(`Could not read that queued event: ${found.error.message}`);
  const row = found.data as (QueuedWebhookRow & { transport: string }) | null;
  if (!row) return { ok: false as const, reason: "not_found" as const };
  if (row.transport !== OUTBOUND_TRANSPORT) return { ok: false as const, reason: "wrong_transport" as const };

  await client
    .from("atlas_outbox")
    .update({ status: "pending", next_attempt_at: new Date().toISOString(), last_error: null })
    .eq("id", row.id);

  const summary = await deliverPendingOutbound(client, 1);
  return { ok: true as const, summary };
}
