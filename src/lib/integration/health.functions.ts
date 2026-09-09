/**
 * Integration health, for the people who have to answer "did it arrive?".
 *
 * Admin-only, and shaped so the answer is a story rather than a row dump:
 * what is configured, what is waiting, what gave up, what came back, and which
 * inbound events were recorded but deliberately not applied.
 */
import { createServerFn } from "@tanstack/react-start";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

export type IntegrationHealth = {
  configuration: {
    atlasEndpointConfigured: boolean;
    outboundSecretConfigured: boolean;
    inboundSecretConfigured: boolean;
    subjectMaskConfigured: boolean;
    drainSecretConfigured: boolean;
    replayToleranceSeconds: number;
  };
  outbound: {
    pending: number;
    synced: number;
    deadLetter: number;
    oldestPendingAt: string | null;
    maxAttempts: number;
  };
  inbound: {
    received: number;
    applied: number;
    unmapped: number;
    refused: number;
    conflict: number;
    lastReceivedAt: string | null;
  };
  recentAttempts: {
    id: string;
    direction: string;
    attempt: number;
    eventType: string;
    classification: string;
    responseStatus: number | null;
    detail: string | null;
    createdAt: string;
  }[];
  recentInbound: {
    id: string;
    eventType: string;
    processingState: string;
    processingDetail: string | null;
    receivedAt: string;
  }[];
  stalled: {
    id: string;
    eventType: string | null;
    attempts: number;
    lastError: string | null;
    occurredAt: string;
  }[];
};

async function assertAdmin(context: { supabase: any; userId: string }) {
  const { data, error } = await context.supabase.rpc("has_role", {
    _user_id: context.userId,
    _role: "admin",
  });
  if (error) throw new Error(`Could not confirm your access: ${error.message}`);
  if (!data) throw new Error("Forbidden");
}

export const getIntegrationHealth = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<IntegrationHealth> => {
    await assertAdmin(context);

    const { OUTBOUND_TRANSPORT, atlasWebhookUrl, inboundSecret, outboundSecret } = await import("./config");
    const { replayToleranceSeconds } = await import("./signature.server");
    const { MAX_DELIVERY_ATTEMPTS } = await import("./outbound.server");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    const [queue, inbound, attempts, recentInbound, stalled] = await Promise.all([
      supabaseAdmin
        .from("atlas_outbox")
        .select("status, occurred_at")
        .eq("transport", OUTBOUND_TRANSPORT)
        .order("occurred_at", { ascending: true })
        .limit(2000),
      supabaseAdmin
        .from("integration_inbound_events")
        .select("processing_state, received_at")
        .order("received_at", { ascending: false })
        .limit(2000),
      supabaseAdmin
        .from("integration_delivery_attempts")
        .select("id, direction, attempt, event_type, classification, response_status, detail, created_at")
        .order("created_at", { ascending: false })
        .limit(20),
      supabaseAdmin
        .from("integration_inbound_events")
        .select("id, event_type, processing_state, processing_detail, received_at")
        .order("received_at", { ascending: false })
        .limit(20),
      supabaseAdmin
        .from("atlas_outbox")
        .select("id, event_type, attempts, last_error, occurred_at")
        .eq("transport", OUTBOUND_TRANSPORT)
        .eq("status", "dead_letter")
        .order("occurred_at", { ascending: false })
        .limit(20),
    ]);

    const queueRows = (queue.data ?? []) as { status: string; occurred_at: string }[];
    const inboundRows = (inbound.data ?? []) as { processing_state: string; received_at: string }[];
    const countBy = (rows: { status?: string; processing_state?: string }[], key: string, value: string) =>
      rows.filter((row) => (row as Record<string, unknown>)[key] === value).length;

    return {
      configuration: {
        atlasEndpointConfigured: atlasWebhookUrl() !== null,
        outboundSecretConfigured: Boolean(outboundSecret()),
        inboundSecretConfigured: Boolean(inboundSecret()),
        subjectMaskConfigured: Boolean(process.env["HOMEFLOW_SUBJECT_HMAC_SECRET"]),
        drainSecretConfigured: Boolean(process.env["ATLAS_DRAIN_SECRET"]),
        replayToleranceSeconds: replayToleranceSeconds(),
      },
      outbound: {
        pending: countBy(queueRows, "status", "pending"),
        synced: countBy(queueRows, "status", "synced"),
        deadLetter: countBy(queueRows, "status", "dead_letter"),
        oldestPendingAt: queueRows.find((row) => row.status === "pending")?.occurred_at ?? null,
        maxAttempts: MAX_DELIVERY_ATTEMPTS,
      },
      inbound: {
        received: inboundRows.length,
        applied: countBy(inboundRows, "processing_state", "applied"),
        unmapped: countBy(inboundRows, "processing_state", "unmapped"),
        refused: countBy(inboundRows, "processing_state", "refused"),
        conflict: countBy(inboundRows, "processing_state", "conflict"),
        lastReceivedAt: inboundRows[0]?.received_at ?? null,
      },
      recentAttempts: ((attempts.data ?? []) as any[]).map((row) => ({
        id: row.id,
        direction: row.direction,
        attempt: row.attempt,
        eventType: row.event_type,
        classification: row.classification,
        responseStatus: row.response_status ?? null,
        detail: row.detail ?? null,
        createdAt: row.created_at,
      })),
      recentInbound: ((recentInbound.data ?? []) as any[]).map((row) => ({
        id: row.id,
        eventType: row.event_type,
        processingState: row.processing_state,
        processingDetail: row.processing_detail ?? null,
        receivedAt: row.received_at,
      })),
      stalled: ((stalled.data ?? []) as any[]).map((row) => ({
        id: row.id,
        eventType: row.event_type ?? null,
        attempts: row.attempts,
        lastError: row.last_error ?? null,
        occurredAt: row.occurred_at,
      })),
    };
  });

/** Replay one stalled outbound event. The envelope never changes; only counters do. */
export const replayOutboundEvent = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: { outboxId: string }) => {
    if (!/^[0-9a-f-]{36}$/i.test(input.outboxId)) throw new Error("That is not a queued event id");
    return input;
  })
  .handler(async ({ data, context }) => {
    await assertAdmin(context);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { replayOutbound } = await import("./outbound.server");
    return replayOutbound(supabaseAdmin, data.outboxId);
  });

/**
 * Inbound events Atlas sent that Home Flow recorded but did not apply.
 *
 * These are the honest disagreements: an unknown mapping, a refusal, or a
 * conflict. They are grouped by the opaque subject reference — the only project
 * handle that crosses the boundary — so an operator can see which property's
 * continuity is drifting without ever seeing an address.
 */
export type InboundException = {
  id: string;
  eventId: string;
  eventType: string;
  processingState: string;
  reason: string;
  subjectType: string | null;
  subjectRef: string | null;
  correlationId: string | null;
  occurredAt: string;
  receivedAt: string;
  dataKeys: string[];
  resyncRequested: boolean;
};

export type InboundExceptionGroup = {
  subjectRef: string | null;
  subjectType: string | null;
  events: InboundException[];
};

const EXCEPTION_STATES = ["unmapped", "conflict", "refused"] as const;

export const getInboundExceptions = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<InboundExceptionGroup[]> => {
    await assertAdmin(context);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    const [events, resyncs] = await Promise.all([
      supabaseAdmin
        .from("integration_inbound_events")
        .select(
          "id, event_id, event_type, processing_state, processing_detail, subject_type, subject_ref, correlation_id, occurred_at, received_at, envelope",
        )
        .in("processing_state", EXCEPTION_STATES as unknown as string[])
        .order("received_at", { ascending: false })
        .limit(200),
      supabaseAdmin
        .from("atlas_outbox")
        .select("causation_id")
        .eq("event_type", "homeflow.sync.requested")
        .limit(500),
    ]);

    const alreadyRequested = new Set(
      ((resyncs.data ?? []) as { causation_id: string | null }[])
        .map((row) => row.causation_id)
        .filter((value): value is string => Boolean(value)),
    );

    const groups = new Map<string, InboundExceptionGroup>();
    for (const row of (events.data ?? []) as any[]) {
      const envelope = (row.envelope ?? {}) as { data?: Record<string, unknown> };
      const item: InboundException = {
        id: row.id,
        eventId: row.event_id,
        eventType: row.event_type,
        processingState: row.processing_state,
        reason: row.processing_detail ?? "no reason recorded",
        subjectType: row.subject_type ?? null,
        subjectRef: row.subject_ref ?? null,
        correlationId: row.correlation_id ?? null,
        occurredAt: row.occurred_at,
        receivedAt: row.received_at,
        dataKeys: Object.keys(envelope.data ?? {}).sort(),
        resyncRequested: alreadyRequested.has(row.event_id),
      };
      const key = item.subjectRef ?? "unattributed";
      const group = groups.get(key);
      if (group) group.events.push(item);
      else groups.set(key, { subjectRef: item.subjectRef, subjectType: item.subjectType, events: [item] });
    }
    return [...groups.values()];
  });

/**
 * Replay a stored Atlas event through the mapping step only.
 *
 * The envelope and the verification outcome recorded at receipt are preserved
 * exactly; nothing is re-verified, because the delivery already happened and
 * re-signing it would invent a fact. Only the mapping is attempted again, which
 * is what changes when Home Flow gains a surface that can own the event.
 */
export const replayInboundEvent = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: { eventId: string }) => {
    if (!/^[0-9a-f-]{36}$/i.test(input.eventId)) throw new Error("That is not an Atlas event id");
    return input;
  })
  .handler(async ({ data, context }) => {
    await assertAdmin(context);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { applyInbound } = await import("./inbound.server");
    const { InboundEnvelopeSchema } = await import("./envelope");
    const { atlasLog } = await import("../atlas/log.server");

    const record = await supabaseAdmin
      .from("integration_inbound_events")
      .select("id, event_id, verification, envelope, processing_state")
      .eq("event_id", data.eventId)
      .maybeSingle();
    if (record.error) throw new Error(`Could not read that event: ${record.error.message}`);
    if (!record.data) return { ok: false as const, reason: "no such received event" };

    const stored = record.data as {
      id: string;
      event_id: string;
      verification: string;
      envelope: unknown;
      processing_state: string;
    };
    if (stored.verification !== "verified") {
      return { ok: false as const, reason: `stored verification is ${stored.verification}; not replayed` };
    }

    const envelope = InboundEnvelopeSchema.safeParse(stored.envelope);
    if (!envelope.success) {
      return { ok: false as const, reason: "the stored envelope no longer matches the accepted contract" };
    }

    const applied = await applyInbound(supabaseAdmin, envelope.data as any, stored.id);
    atlasLog({
      level: "info",
      action: "integration.inbound.replayed",
      recordId: stored.event_id,
      detail: `${stored.processing_state} -> ${applied.state}`,
    });
    return {
      ok: true as const,
      eventId: stored.event_id,
      previousState: stored.processing_state,
      processingState: applied.state,
      detail: applied.detail,
    };
  });

/**
 * Ask Atlas to resend what it believes about one subject.
 *
 * This is the safe next step for a disagreement: Home Flow never edits what
 * Atlas said, it asks again. The request is queued as an ordinary outbound
 * event, caused by the exception, so the paper trail explains itself.
 */
export const requestAtlasResync = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: { eventId: string }) => {
    if (!/^[0-9a-f-]{36}$/i.test(input.eventId)) throw new Error("That is not an Atlas event id");
    return input;
  })
  .handler(async ({ data, context }) => {
    await assertAdmin(context);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { recordOutboundEvent } = await import("./outbound.server");

    const record = await supabaseAdmin
      .from("integration_inbound_events")
      .select("event_id, event_type, subject_type, subject_ref, correlation_id, processing_state, processing_detail")
      .eq("event_id", data.eventId)
      .maybeSingle();
    if (record.error) throw new Error(`Could not read that event: ${record.error.message}`);
    if (!record.data) return { ok: false as const, reason: "no such received event" };

    const row = record.data as {
      event_id: string;
      event_type: string;
      subject_type: string | null;
      subject_ref: string | null;
      correlation_id: string | null;
      processing_state: string;
      processing_detail: string | null;
    };

    const result = await recordOutboundEvent(supabaseAdmin, {
      eventType: "homeflow.sync.requested",
      subjectType: row.subject_type,
      purpose: "reconciliation",
      ...(row.correlation_id ? { correlationId: row.correlation_id } : {}),
      causationId: row.event_id,
      data: {
        requested_subject_ref: row.subject_ref,
        unresolved_event_type: row.event_type,
        unresolved_state: row.processing_state,
      },
      basis: `operator requested resync after ${row.processing_state}`,
    } as any);
    if (!result.ok) return { ok: false as const, reason: result.problems.join("; ") };
    return { ok: true as const, eventId: result.eventId };
  });

/**
 * Audit evidence for one correlation or one window, as a single bundle.
 *
 * Delivery attempts and received events are the two immutable halves of the
 * story; exporting them together means an auditor never has to trust a summary.
 * Envelopes are exported redacted — shapes and identities, not bodies.
 */
/** Rows are exported as read from the database; JSON in, JSON out. */
type AuditRow = Record<string, any>;

export type IntegrationAuditBundle = {
  generated_at: string;
  filter: { correlation_id: string | null; from: string | null; to: string | null };
  counts: { outbound_events: number; delivery_attempts: number; inbound_events: number };
  outbound_events: AuditRow[];
  delivery_attempts: AuditRow[];
  inbound_events: AuditRow[];
};

export const exportIntegrationAudit = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: { correlationId?: string | null; from?: string | null; to?: string | null }) => {
    if (input.correlationId && !/^[0-9a-f-]{36}$/i.test(input.correlationId)) {
      throw new Error("That is not a correlation id");
    }
    for (const value of [input.from, input.to]) {
      if (value && Number.isNaN(Date.parse(value))) throw new Error("Those dates could not be read");
    }
    return input;
  })
  .handler(async ({ data, context }): Promise<IntegrationAuditBundle> => {
    await assertAdmin(context);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { redactEnvelope } = await import("./envelope");

    const correlationId = data.correlationId ?? null;
    const from = data.from ?? null;
    const to = data.to ?? null;
    const LIMIT = 1000;

    let outboundQuery = supabaseAdmin
      .from("atlas_outbox")
      .select(
        "id, event_id, event_type, event_version, destination, status, attempts, transport, purpose, subject_ref, correlation_id, causation_id, idempotency_key, occurred_at, created_at, last_error",
      )
      .order("occurred_at", { ascending: false })
      .limit(LIMIT);
    let inboundQuery = supabaseAdmin
      .from("integration_inbound_events")
      .select(
        "id, event_id, event_type, event_version, source, destination, subject_type, subject_ref, correlation_id, causation_id, purpose, verification, delivery_id, processing_state, processing_detail, occurred_at, received_at, applied_at, envelope",
      )
      .order("received_at", { ascending: false })
      .limit(LIMIT);
    let attemptsQuery = supabaseAdmin
      .from("integration_delivery_attempts")
      .select(
        "id, outbox_id, inbound_event_id, direction, attempt, delivery_id, event_type, correlation_id, response_status, classification, detail, created_at",
      )
      .order("created_at", { ascending: false })
      .limit(LIMIT);

    if (correlationId) {
      outboundQuery = outboundQuery.eq("correlation_id", correlationId);
      inboundQuery = inboundQuery.eq("correlation_id", correlationId);
      attemptsQuery = attemptsQuery.eq("correlation_id", correlationId);
    }
    if (from) {
      outboundQuery = outboundQuery.gte("occurred_at", from);
      inboundQuery = inboundQuery.gte("received_at", from);
      attemptsQuery = attemptsQuery.gte("created_at", from);
    }
    if (to) {
      outboundQuery = outboundQuery.lte("occurred_at", to);
      inboundQuery = inboundQuery.lte("received_at", to);
      attemptsQuery = attemptsQuery.lte("created_at", to);
    }

    const [outbound, inbound, attempts] = await Promise.all([outboundQuery, inboundQuery, attemptsQuery]);
    for (const result of [outbound, inbound, attempts]) {
      if (result.error) throw new Error(`Could not assemble the audit bundle: ${result.error.message}`);
    }

    const inboundRows = ((inbound.data ?? []) as any[]).map((row) => {
      const { envelope, ...rest } = row;
      const parsed = envelope as Record<string, unknown> | null;
      return {
        ...rest,
        envelope: parsed ? redactEnvelope(parsed as any) : null,
      };
    });

    return {
      generated_at: new Date().toISOString(),
      filter: { correlation_id: correlationId, from, to },
      counts: {
        outbound_events: (outbound.data ?? []).length,
        delivery_attempts: (attempts.data ?? []).length,
        inbound_events: inboundRows.length,
      },
      outbound_events: (outbound.data ?? []) as AuditRow[],
      delivery_attempts: (attempts.data ?? []) as AuditRow[],
      inbound_events: inboundRows as AuditRow[],
    };
  });
