/**
 * Operator queries over the webhook receipt ledger. Server-only.
 *
 * Browsing, counting, hashing and replaying live here so the server-function
 * module above stays a thin wrapper. Every read is redaction-free by design:
 * payload bodies are never returned, only a stable hash of them, so an operator
 * can prove two deliveries carried the same bytes without seeing either.
 */
import { createHash } from "crypto";
import type { SupabaseClient } from "@supabase/supabase-js";

import { WEBHOOK_SOURCES, parseWebhookDelivery, type WebhookSource } from "./payloads";
import { RECEIPT_REPLAY_WINDOW_HOURS, receiptReplayEligibility } from "./replay";
import { webhookLog } from "./log.server";
import { metricForReason, recordWebhookMetric } from "./metrics";
import { recordReplayAttempt, listReplayAttempts, type ReplayAttempt } from "./attempts";
import type { ReceiptSnapshot } from "./diff";

export type ReceiptRow = {
  id: string;
  source: string;
  eventId: string;
  event: string;
  reference: string | null;
  correlationId: string | null;
  occurredAt: string;
  receivedAt: string;
  processingState: string;
  processingDetail: string | null;
  appliedAt: string | null;
  payloadSha256: string;
  outcome: "applied" | "duplicate" | "refused" | "unmapped" | "pending";
  replayable: boolean;
  replayBlockedReason: string | null;
};

export type ReceiptQuery = {
  source?: string | undefined;
  correlationId?: string | undefined;
  from?: string | undefined;
  to?: string | undefined;
  outcome?: string | undefined;
  limit?: number | undefined;
};

/** Stable hash of a stored payload: key order never changes the answer. */
export function payloadHash(payload: unknown): string {
  return createHash("sha256").update(canonicalise(payload)).digest("hex");
}

function canonicalise(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value ?? null);
  if (Array.isArray(value)) return `[${value.map(canonicalise).join(",")}]`;
  const entries = Object.entries(value as Record<string, unknown>).sort(([a], [b]) => a.localeCompare(b));
  return `{${entries.map(([key, item]) => `${JSON.stringify(key)}:${canonicalise(item)}`).join(",")}}`;
}

function outcomeFor(state: string, appliedAt: string | null): ReceiptRow["outcome"] {
  if (appliedAt || state === "applied") return "applied";
  if (state === "duplicate") return "duplicate";
  if (state === "unmapped" || state === "conflict") return "unmapped";
  if (state === "refused") return "refused";
  return "pending";
}

export async function listWebhookReceipts(
  client: SupabaseClient,
  query: ReceiptQuery,
  now = Date.now(),
): Promise<ReceiptRow[]> {
  let builder = client
    .from("webhook_receipts")
    .select(
      "id, source, event_id, event_name, reference, correlation_id, occurred_at, received_at, processing_state, processing_detail, applied_at, payload",
    )
    .order("received_at", { ascending: false })
    .limit(Math.min(Math.max(query.limit ?? 100, 1), 500));

  if (query.source && (WEBHOOK_SOURCES as readonly string[]).includes(query.source)) {
    builder = builder.eq("source", query.source);
  }
  if (query.correlationId?.trim()) {
    builder = builder.eq("correlation_id", query.correlationId.trim());
  }
  if (query.from) builder = builder.gte("received_at", new Date(query.from).toISOString());
  if (query.to) builder = builder.lte("received_at", new Date(query.to).toISOString());

  const { data, error } = await builder;
  if (error) throw new Error(`Could not read the receipt ledger: ${error.message}`);

  const rows = (data ?? []).map((row: Record<string, any>) => {
    const eligibility = receiptReplayEligibility(
      {
        processingState: row.processing_state as string,
        appliedAt: (row.applied_at as string | null) ?? null,
        receivedAt: row.received_at as string,
      },
      { now },
    );
    return {
      id: row.id as string,
      source: row.source as string,
      eventId: row.event_id as string,
      event: row.event_name as string,
      reference: (row.reference as string | null) ?? null,
      correlationId: (row.correlation_id as string | null) ?? null,
      occurredAt: row.occurred_at as string,
      receivedAt: row.received_at as string,
      processingState: row.processing_state as string,
      processingDetail: (row.processing_detail as string | null) ?? null,
      appliedAt: (row.applied_at as string | null) ?? null,
      payloadSha256: payloadHash(row.payload),
      outcome: outcomeFor(row.processing_state as string, (row.applied_at as string | null) ?? null),
      replayable: eligibility.ok,
      replayBlockedReason: eligibility.ok ? null : eligibility.reason,
    } satisfies ReceiptRow;
  });

  if (query.outcome && query.outcome !== "all") return rows.filter((row) => row.outcome === query.outcome);
  return rows;
}

export type ReceiptLedgerCounts = {
  bySource: Record<string, Record<string, number>>;
  totals: Record<string, number>;
};

export async function receiptLedgerCounts(client: SupabaseClient): Promise<ReceiptLedgerCounts> {
  const { data, error } = await client
    .from("webhook_receipts")
    .select("source, processing_state, applied_at")
    .order("received_at", { ascending: false })
    .limit(2000);
  if (error) throw new Error(`Could not count receipts: ${error.message}`);

  const totals: Record<string, number> = {};
  const bySource: Record<string, Record<string, number>> = {};
  for (const row of data ?? []) {
    const outcome = outcomeFor(
      (row as any).processing_state as string,
      ((row as any).applied_at as string | null) ?? null,
    );
    const source = (row as any).source as string;
    totals[outcome] = (totals[outcome] ?? 0) + 1;
    bySource[source] = bySource[source] ?? {};
    bySource[source][outcome] = (bySource[source][outcome] ?? 0) + 1;
  }
  return { totals, bySource };
}

export type ReplayResult =
  | { ok: true; state: string; detail: string; receiptId: string; attempt: ReplayAttempt }
  | {
      ok: false;
      reason: "not_found" | "already_applied" | "outside_replay_window" | "not_replayable" | "invalid_payload";
      detail?: string;
    };

/**
 * Re-run handling for one stored receipt.
 *
 * Double application is prevented by claiming the row first: the update only
 * matches while `applied_at` is still null, so two operators pressing the same
 * button race for one claim and the loser is told the work is already done.
 */
export async function replayWebhookReceipt(
  client: SupabaseClient,
  receiptId: string,
  options: {
    now?: number;
    attemptedBy?: string | null;
    apply?: (
      c: SupabaseClient,
      event: ReturnType<typeof parseWebhookDelivery> extends never ? never : any,
    ) => Promise<{ state: string; detail: string }>;
  } = {},
): Promise<ReplayResult> {
  const now = options.now ?? Date.now();
  const { data: row, error } = await client
    .from("webhook_receipts")
    .select(
      "id, source, event_id, event_name, reference, correlation_id, occurred_at, received_at, processing_state, applied_at, payload",
    )
    .eq("id", receiptId)
    .maybeSingle();
  if (error) throw new Error(`Could not read that receipt: ${error.message}`);
  if (!row) return { ok: false, reason: "not_found" };

  const eligibility = receiptReplayEligibility(
    {
      processingState: (row as any).processing_state as string,
      appliedAt: ((row as any).applied_at as string | null) ?? null,
      receivedAt: (row as any).received_at as string,
    },
    { now },
  );
  if (!eligibility.ok) return { ok: false, reason: eligibility.reason };

  const parsed = parseWebhookDelivery((row as any).source as WebhookSource, {
    event_id: (row as any).event_id,
    event: (row as any).event_name,
    occurred_at: (row as any).occurred_at,
    ...((row as any).reference ? { reference: (row as any).reference } : {}),
    ...((row as any).correlation_id ? { correlation_id: (row as any).correlation_id } : {}),
    data: (row as any).payload ?? {},
  });
  if (!parsed.ok) return { ok: false, reason: "invalid_payload", detail: parsed.problems.join("; ") };

  // Claim the receipt: only one replay may proceed past this point.
  const claim = await client
    .from("webhook_receipts")
    .update({ processing_state: "replaying", processing_detail: "replay claimed by an administrator" })
    .eq("id", receiptId)
    .is("applied_at", null)
    .neq("processing_state", "replaying")
    .select("id");
  if (claim.error) throw new Error(`Could not claim that receipt: ${claim.error.message}`);
  if (!claim.data || claim.data.length === 0) return { ok: false, reason: "already_applied" };

  const apply =
    options.apply ??
    (async (c: SupabaseClient, event: any) => {
      const { applyWebhookEvent } = await import("./handlers.server");
      return applyWebhookEvent(c, event);
    });

  let outcome: { state: string; detail: string };
  try {
    outcome = await apply(client, parsed.event);
  } catch (cause) {
    outcome = { state: "refused", detail: cause instanceof Error ? cause.message : "replay failed" };
  }

  const appliedAt = outcome.state === "applied" ? new Date(now).toISOString() : null;
  await client
    .from("webhook_receipts")
    .update({
      processing_state: outcome.state,
      processing_detail: outcome.detail,
      applied_at: appliedAt,
    })
    .eq("id", receiptId);

  // The re-run reads the stored bytes, so the hash must match; the attempt
  // record keeps the original outcome alongside the new one for comparison.
  const before = receiptSnapshot(row as Record<string, any>);
  const attempt = recordReplayAttempt({
    receiptId,
    ...(options.attemptedBy ? { attemptedBy: options.attemptedBy } : {}),
    before,
    after: {
      ...before,
      processingState: outcome.state,
      processingDetail: outcome.detail,
      appliedAt,
    },
    at: new Date(now),
  });

  webhookLog({
    level: outcome.state === "applied" ? "info" : "warn",
    action: outcome.state === "applied" ? "webhook.applied" : "webhook.unmapped",
    source: (row as any).source as string,
    reasonCode: outcome.state,
    detail: `replay: ${outcome.detail}`,
    receiptId,
    eventId: (row as any).event_id as string,
  });
  recordWebhookMetric((row as any).source as string, metricForReason(outcome.state));

  return { ok: true, state: outcome.state, detail: outcome.detail, receiptId, attempt };
}

/** The comparable shape of one receipt: hash plus decoded envelope fields. */
export function receiptSnapshot(row: Record<string, any>): ReceiptSnapshot {
  return {
    payloadSha256: payloadHash(row.payload),
    source: row.source as string,
    eventId: row.event_id as string,
    event: row.event_name as string,
    reference: (row.reference as string | null) ?? null,
    correlationId: (row.correlation_id as string | null) ?? null,
    occurredAt: row.occurred_at as string,
    processingState: row.processing_state as string,
    processingDetail: (row.processing_detail as string | null) ?? null,
    appliedAt: (row.applied_at as string | null) ?? null,
  };
}

/** Attempts recorded on this worker, newest first. */
export function replayAttempts(filter: { receiptId?: string; correlationId?: string } = {}): ReplayAttempt[] {
  return listReplayAttempts(filter);
}

function csvCell(value: unknown): string {
  const text = value === null || value === undefined ? "" : String(value);
  return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

export function receiptsToCsv(receipts: ReceiptRow[], attempts: ReplayAttempt[] = []): string {
  const header = [
    "record_kind",
    "receipt_id",
    "attempt_id",
    "source",
    "outcome",
    "correlation_id",
    "timestamp",
    "payload_sha256",
    "event_id",
    "event",
    "detail",
  ];
  const lines = [header.join(",")];

  for (const receipt of receipts) {
    lines.push(
      [
        "receipt",
        receipt.id,
        "",
        receipt.source,
        receipt.outcome,
        receipt.correlationId ?? "",
        receipt.receivedAt,
        receipt.payloadSha256,
        receipt.eventId,
        receipt.event,
        receipt.processingDetail ?? "",
      ]
        .map(csvCell)
        .join(","),
    );
  }

  for (const attempt of attempts) {
    lines.push(
      [
        "replay_attempt",
        attempt.receiptId,
        attempt.attemptId,
        attempt.after.source,
        attempt.after.processingState,
        attempt.after.correlationId ?? "",
        attempt.attemptedAt,
        attempt.after.payloadSha256,
        attempt.after.eventId,
        attempt.after.event,
        attempt.after.processingDetail ?? "",
      ]
        .map(csvCell)
        .join(","),
    );
  }

  return `${lines.join("\n")}\n`;
}

export { RECEIPT_REPLAY_WINDOW_HOURS };
