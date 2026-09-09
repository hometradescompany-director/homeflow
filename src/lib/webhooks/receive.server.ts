/**
 * Vendor webhook receiver. Server-only.
 *
 * Order is not negotiable: source, size, signature, freshness, JSON, contract,
 * then a durable receipt — and only after the receipt exists does anything in
 * Home Flow change. The receipt carries the caller's own `event_id`, and the
 * database holds one receipt per source and event id, so a redelivery is
 * recognised by the unique index rather than by hope.
 *
 * A caller that retries is doing the right thing. The second delivery of the
 * same event is answered `200 { duplicate: true }` and nothing is applied
 * twice; a first delivery is answered `202`.
 */
import type { SupabaseClient } from "@supabase/supabase-js";

import { webhookLog } from "./log.server";
import { metricForReason, recordWebhookMetric } from "./metrics";
import {
  MAX_WEBHOOK_BODY_BYTES,
  isWebhookSource,
  parseWebhookDelivery,
  type WebhookEvent,
} from "./payloads";
import { webhookSecretsForSource } from "./secrets";
import { SIGNATURE_HEADER, TIMESTAMP_HEADER, statusForFailure, verifyWebhook } from "./verify.server";

export type WebhookOutcome = { status: number; body: Record<string, unknown> };

/** Postgres unique-violation: the same source and event id already landed. */
const UNIQUE_VIOLATION = "23505";

export type ReceiveInput = {
  source: string;
  rawBody: string;
  signature: string | null;
  timestamp: string | null;
  contentLength?: string | null;
  secret?: string | undefined;
  env?: Record<string, string | undefined>;
  now?: number;
  apply?: (client: SupabaseClient, event: WebhookEvent) => Promise<{ state: string; detail: string }>;
};

function note(entry: Parameters<typeof webhookLog>[0]) {
  webhookLog(entry);
  recordWebhookMetric(entry.source, metricForReason(entry.reasonCode));
}

export async function receiveVendorWebhook(
  client: SupabaseClient,
  input: ReceiveInput,
): Promise<WebhookOutcome> {
  const { source } = input;

  if (!isWebhookSource(source)) {
    note({ level: "warn", action: "webhook.rejected", source, reasonCode: "unknown_source" });
    return { status: 404, body: { accepted: false, reason: "unknown_source" } };
  }

  const declared = Number(input.contentLength ?? "0");
  if (Number.isFinite(declared) && declared > MAX_WEBHOOK_BODY_BYTES) {
    note({ level: "warn", action: "webhook.rejected", source, reasonCode: "body_too_large" });
    return {
      status: 413,
      body: { accepted: false, reason: "body_too_large", max_body_bytes: MAX_WEBHOOK_BODY_BYTES },
    };
  }
  if (Buffer.byteLength(input.rawBody, "utf8") > MAX_WEBHOOK_BODY_BYTES) {
    note({ level: "warn", action: "webhook.rejected", source, reasonCode: "body_too_large" });
    return {
      status: 413,
      body: { accepted: false, reason: "body_too_large", max_body_bytes: MAX_WEBHOOK_BODY_BYTES },
    };
  }

  const verified = verifyWebhook({
    ...(input.secret
      ? { secret: input.secret }
      : { secrets: webhookSecretsForSource(source, input.env ?? process.env) }),
    source,
    rawBody: input.rawBody,
    signature: input.signature,
    timestamp: input.timestamp,
    ...(input.now !== undefined ? { now: input.now } : {}),
  });
  if (!verified.ok) {
    note({ level: "warn", action: "webhook.rejected", source, reasonCode: verified.reason });
    return {
      status: statusForFailure(verified.reason),
      body: { accepted: false, reason: verified.reason },
    };
  }

  let parsedJson: unknown;
  try {
    parsedJson = JSON.parse(input.rawBody);
  } catch {
    note({ level: "warn", action: "webhook.rejected", source, reasonCode: "body_not_json" });
    return { status: 400, body: { accepted: false, reason: "body_not_json" } };
  }

  const parsed = parseWebhookDelivery(source, parsedJson);
  if (!parsed.ok) {
    const candidate = parsedJson as { event_id?: unknown; event?: unknown; correlation_id?: unknown };
    note({
      level: "warn",
      action: "webhook.rejected",
      source,
      reasonCode: parsed.reason,
      problems: parsed.problems,
      ...(typeof candidate.event_id === "string" ? { eventId: candidate.event_id } : {}),
      ...(typeof candidate.event === "string" ? { event: candidate.event } : {}),
      ...(typeof candidate.correlation_id === "string" ? { correlationId: candidate.correlation_id } : {}),
    });
    return { status: 422, body: { accepted: false, reason: parsed.reason, problems: parsed.problems } };
  }

  const event = parsed.event;
  const logIdentity = {
    source,
    eventId: event.eventId,
    event: event.event,
    ...(event.correlationId ? { correlationId: event.correlationId } : {}),
  };

  const receipt = await client
    .from("webhook_receipts")
    .insert({
      source,
      event_id: event.eventId,
      event_name: event.event,
      reference: event.reference ?? null,
      correlation_id: event.correlationId ?? null,
      occurred_at: event.occurredAt,
      payload: event.data,
    })
    .select("id")
    .single();

  if (receipt.error) {
    if ((receipt.error as { code?: string }).code === UNIQUE_VIOLATION) {
      note({ level: "info", action: "webhook.duplicate", reasonCode: "already_received", ...logIdentity });
      return { status: 200, body: { accepted: true, duplicate: true, event: event.event } };
    }
    note({
      level: "error",
      action: "webhook.failed",
      reasonCode: "receipt_write_failed",
      detail: receipt.error.message,
      ...logIdentity,
    });
    return { status: 500, body: { accepted: false, reason: "receipt_write_failed" } };
  }

  const receiptId = receipt.data.id as string;
  note({ level: "info", action: "webhook.received", reasonCode: "verified", receiptId, ...logIdentity });

  const apply =
    input.apply ??
    (async (c: SupabaseClient, e: WebhookEvent) => {
      const { applyWebhookEvent } = await import("./handlers.server");
      return applyWebhookEvent(c, e);
    });

  try {
    const outcome = await apply(client, event);
    await client
      .from("webhook_receipts")
      .update({
        processing_state: outcome.state,
        processing_detail: outcome.detail,
        applied_at: outcome.state === "applied" ? new Date().toISOString() : null,
      })
      .eq("id", receiptId);

    note({
      level: outcome.state === "applied" ? "info" : "warn",
      action: outcome.state === "applied" ? "webhook.applied" : "webhook.unmapped",
      reasonCode: outcome.state,
      detail: outcome.detail,
      receiptId,
      ...logIdentity,
    });

    return {
      status: 202,
      body: { accepted: true, duplicate: false, event: event.event, handling: outcome.state },
    };
  } catch (error) {
    const detail = error instanceof Error ? error.message : "unknown handling failure";
    await client
      .from("webhook_receipts")
      .update({ processing_state: "refused", processing_detail: detail })
      .eq("id", receiptId);
    note({
      level: "error",
      action: "webhook.failed",
      reasonCode: "handling_failed",
      detail,
      receiptId,
      ...logIdentity,
    });
    // The receipt exists, so the caller may safely retry: the redelivery is
    // recognised as a duplicate and will not be applied twice.
    return { status: 500, body: { accepted: false, reason: "handling_failed" } };
  }
}

export { SIGNATURE_HEADER, TIMESTAMP_HEADER };
