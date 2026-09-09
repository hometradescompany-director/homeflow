/**
 * Inbound: Atlas → Home Flow. Server-only.
 *
 * Order matters and is not negotiable: signature, freshness, envelope,
 * permission, deduplication, durable record — and only then any mapping into
 * Home Flow state. Nothing Atlas says is applied before it has been recorded
 * exactly as it arrived, so every later effect can be explained by a stored
 * fact rather than by a guess about what was received.
 *
 * Atlas never overwrites customer-authored source data. Where an event would
 * imply that, the record is kept and marked `refused` or `unmapped` — a visible
 * disagreement rather than a silent edit.
 */
import type { SupabaseClient } from "@supabase/supabase-js";

import { atlasLog } from "../atlas/log.server";
import { inboundAtlasSecrets } from "../webhooks/secrets";
import { OUTBOUND_TRANSPORT } from "./config";
import {
  ATLAS_SOURCE,
  ENVELOPE_VERSION,
  ENVELOPE_VERSION_HEADER,
  HOMEFLOW_SOURCE,
  InboundEnvelopeSchema,
  expectedEnvelopeContract,
  forbiddenDataPaths,
  negotiateEnvelopeVersion,
  redactEnvelope,
  type IntegrationEnvelope,
} from "./envelope";
import { recordOutboundEvent } from "./outbound.server";
import { ET_HEADERS, statusForSignatureFailure, verifyDelivery } from "./signature.server";

export type ProcessingState = "accepted" | "applied" | "refused" | "unmapped" | "conflict";

export type InboundOutcome = {
  status: number;
  body: Record<string, unknown>;
};

/** Scopes Atlas must claim before Home Flow will let an event touch anything. */
const REQUIRED_SCOPE_BY_TYPE: Record<string, string> = {
  "atlas.event.accepted": "continuity:acknowledge",
  "atlas.sync.acknowledged": "continuity:acknowledge",
  "atlas.processing.completed": "continuity:acknowledge",
  "atlas.processing.refused": "continuity:acknowledge",
  "atlas.resync.requested": "continuity:request",
};

function refuse(status: number, reason: string, detail?: string | string[]): InboundOutcome {
  return {
    status,
    body: { accepted: false, reason, ...(detail ? { detail } : {}) },
  };
}

/**
 * Verify and record one Atlas delivery.
 *
 * `rawBody` is the exact bytes received: it is what the signature covers, and
 * re-serialising before verification would break the contract.
 */
export async function receiveAtlasDelivery(
  client: SupabaseClient,
  input: { headers: Headers; rawBody: string; env?: Record<string, string | undefined>; now?: number },
): Promise<InboundOutcome> {
  const env = input.env ?? process.env;

  const signature = verifyDelivery({
    secrets: inboundAtlasSecrets(env),
    headers: input.headers,
    rawBody: input.rawBody,
    ...(input.now !== undefined ? { now: input.now } : {}),
  });
  if (!signature.ok) {
    atlasLog({
      level: "warn",
      action: "integration.inbound.rejected",
      reasonCode: signature.reason === "secret_unconfigured" ? "unconfigured" : "rejected",
      detail: signature.reason,
    });
    return {
      status: statusForSignatureFailure(signature.reason),
      body: { accepted: false, reason: signature.reason },
    };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(input.rawBody);
  } catch {
    return refuse(400, "body_not_json");
  }

  // Version first: a body written to a contract this build cannot read must be
  // refused with the expected shape, not parsed against the wrong schema.
  const declaredVersion =
    input.headers.get(ENVELOPE_VERSION_HEADER) ??
    (parsed && typeof parsed === "object" ? (parsed as Record<string, unknown>)["event_version"] : null);
  const negotiated = negotiateEnvelopeVersion(declaredVersion);
  if (!negotiated.ok) {
    atlasLog({
      level: "warn",
      action: "integration.inbound.refused",
      reasonCode: "unsupported",
      detail: negotiated.reason,
    });
    return {
      status: 422,
      body: {
        accepted: false,
        reason: negotiated.reason,
        declared_version: negotiated.declared,
        expected: negotiated.expected,
      },
    };
  }

  const envelope = InboundEnvelopeSchema.safeParse(parsed);
  if (!envelope.success) {
    return refuse(
      422,
      "envelope_invalid",
      envelope.error.issues.map((issue) => `${issue.path.join(".") || "envelope"}: ${issue.message}`),
    );
  }
  const event = envelope.data as IntegrationEnvelope;

  if (event.event_version !== ENVELOPE_VERSION) {
    return {
      status: 422,
      body: {
        accepted: false,
        reason: "envelope_version_unsupported",
        declared_version: event.event_version,
        expected: expectedEnvelopeContract(),
      },
    };
  }
  if (event.source !== ATLAS_SOURCE || event.destination !== HOMEFLOW_SOURCE) {
    return refuse(403, "wrong_direction");
  }

  const leaks = forbiddenDataPaths(event.data);
  if (leaks.length > 0) {
    // Atlas should never send these. Recording the body would make Home Flow the
    // place the leak lives, so the delivery is refused without storing it.
    atlasLog({
      level: "warn",
      action: "integration.inbound.refused",
      reasonCode: "privacy",
      recordId: event.event_id,
      problems: leaks,
    });
    return refuse(422, "forbidden_fields", leaks);
  }

  const requiredScope = REQUIRED_SCOPE_BY_TYPE[event.event_type];
  if (requiredScope && !event.permission_context.scopes.includes(requiredScope)) {
    return refuse(403, "scope_missing", requiredScope);
  }

  // Deduplication before any effect: a redelivery is a 200, never a second apply.
  const existing = await client
    .from("integration_inbound_events")
    .select("id, event_id, processing_state, correlation_id")
    .or(`event_id.eq.${event.event_id},idempotency_key.eq.${event.idempotency_key}`)
    .limit(1)
    .maybeSingle();
  if (existing.error && existing.error.code !== "PGRST116") {
    throw new Error(`Could not check for a duplicate delivery: ${existing.error.message}`);
  }
  if (existing.data) {
    const prior = existing.data as { processing_state: string; correlation_id: string | null };
    return {
      status: 200,
      body: {
        accepted: true,
        duplicate: true,
        event_id: event.event_id,
        correlation_id: prior.correlation_id,
        processing_state: prior.processing_state,
      },
    };
  }

  const inserted = await client
    .from("integration_inbound_events")
    .insert({
      event_id: event.event_id,
      idempotency_key: event.idempotency_key,
      event_type: event.event_type,
      event_version: event.event_version,
      source: event.source,
      destination: event.destination,
      subject_type: event.subject_type,
      subject_ref: event.subject_id,
      correlation_id: event.correlation_id,
      causation_id: event.causation_id,
      purpose: event.purpose,
      occurred_at: event.occurred_at,
      delivery_id: signature.deliveryId,
      verification: "verified",
      envelope: event,
      processing_state: "accepted",
    })
    .select("id")
    .maybeSingle();

  if (inserted.error) {
    if (/duplicate key/i.test(inserted.error.message)) {
      return { status: 200, body: { accepted: true, duplicate: true, event_id: event.event_id } };
    }
    throw new Error(`Could not record the inbound Atlas event: ${inserted.error.message}`);
  }

  const recordId = (inserted.data as { id: string } | null)?.id ?? null;
  atlasLog({
    level: "info",
    action: "integration.inbound.accepted",
    recordId: event.event_id,
    detail: event.event_type,
  });

  // Durable acceptance is already the answer. Applying is a separate step, and
  // its outcome is written back onto the record rather than into the reply.
  const applied = await applyInbound(client, event, recordId);

  return {
    status: 202,
    body: {
      accepted: true,
      duplicate: false,
      event_id: event.event_id,
      correlation_id: event.correlation_id,
      processing_state: applied.state,
      ...(applied.detail ? { processing_detail: applied.detail } : {}),
      received: redactEnvelope(event),
    },
  };
}

/**
 * Map only what Home Flow has explicitly authorised.
 *
 * Acknowledgements move Home Flow's own delivery state — that is Home Flow's
 * data about its own outbox, not customer content. Findings, alerts and project
 * state are recorded and left `unmapped` until a Home Flow surface owns them:
 * an unowned mapping would be an invisible overwrite waiting to happen.
 */
export async function applyInbound(
  client: SupabaseClient,
  event: IntegrationEnvelope,
  recordId: string | null,
): Promise<{ state: ProcessingState; detail: string | null }> {
  const finish = async (state: ProcessingState, detail: string | null) => {
    if (recordId) {
      await client
        .from("integration_inbound_events")
        .update({
          processing_state: state,
          processing_detail: detail,
          applied_at: state === "applied" ? new Date().toISOString() : null,
        })
        .eq("id", recordId);
    }
    return { state, detail };
  };

  const referencedEventId = typeof event.data["event_id"] === "string" ? (event.data["event_id"] as string) : null;

  switch (event.event_type) {
    case "atlas.event.accepted":
    case "atlas.sync.acknowledged":
    case "atlas.processing.completed": {
      if (!referencedEventId) return finish("unmapped", "no Home Flow event_id referenced");
      const update = await client
        .from("atlas_outbox")
        .update({ status: "synced", last_error: null })
        .eq("transport", OUTBOUND_TRANSPORT)
        .eq("event_id", referencedEventId);
      if (update.error) return finish("conflict", update.error.message);
      return finish("applied", `acknowledged ${referencedEventId}`);
    }

    case "atlas.processing.refused": {
      if (!referencedEventId) return finish("unmapped", "no Home Flow event_id referenced");
      const reason = typeof event.data["reason"] === "string" ? (event.data["reason"] as string) : "refused by Atlas";
      const update = await client
        .from("atlas_outbox")
        .update({ status: "dead_letter", last_error: `atlas refusal: ${reason}` })
        .eq("transport", OUTBOUND_TRANSPORT)
        .eq("event_id", referencedEventId);
      if (update.error) return finish("conflict", update.error.message);
      return finish("applied", `refused ${referencedEventId}: ${reason}`);
    }

    case "atlas.resync.requested": {
      const result = await recordOutboundEvent(client, {
        eventType: "homeflow.sync.requested",
        subjectType: null,
        purpose: "reconciliation",
        correlationId: event.correlation_id,
        causationId: event.event_id,
        data: { requested_subject_ref: event.subject_id, requested_by: ATLAS_SOURCE },
        basis: "atlas.resync.requested",
      });
      if (!result.ok) return finish("refused", `could not queue resync: ${result.problems.join("; ")}`);
      return finish("applied", `queued homeflow.sync.requested ${result.eventId}`);
    }

    case "atlas.finding.created":
    case "atlas.alert.created":
    case "atlas.project-state.updated":
      // Recorded, visible, and deliberately not applied: these would touch
      // customer-authored state, which Atlas does not own.
      return finish(
        "unmapped",
        "recorded for review; Home Flow does not let Atlas write customer-authored state",
      );

    default:
      return finish("unmapped", `no mapping for ${event.event_type}`);
  }
}

/** The header names Atlas must send, for the health panel and docs. */
export const INBOUND_REQUIRED_HEADERS = ET_HEADERS;
