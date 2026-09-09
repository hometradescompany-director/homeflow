/**
 * Webhook processing counters. Pure, in-memory, no I/O.
 *
 * These are gauges for the operator standing in front of the boundary right
 * now: how many deliveries this worker accepted, recognised as duplicates,
 * refused, or turned away for a bad signature or a bad payload. They are
 * deliberately not durable — the durable record of what arrived is
 * `webhook_receipts`. Counters answer "what is happening", receipts answer
 * "what happened".
 */
import { WEBHOOK_SOURCES, type WebhookSource } from "./payloads";

export const WEBHOOK_METRICS = [
  "accepted",
  "duplicate",
  "refused",
  "validation_failed",
  "signature_failed",
  "oversized",
  "unknown_source",
  "rate_limited",
] as const;

export type WebhookMetric = (typeof WEBHOOK_METRICS)[number];

export type WebhookMetricsSnapshot = {
  since: string;
  totals: Record<WebhookMetric, number>;
  bySource: Record<string, Record<WebhookMetric, number>>;
  lastEventAt: string | null;
};

function emptyTotals(): Record<WebhookMetric, number> {
  return Object.fromEntries(WEBHOOK_METRICS.map((metric) => [metric, 0])) as Record<WebhookMetric, number>;
}

let since = new Date().toISOString();
let lastEventAt: string | null = null;
let totals = emptyTotals();
let bySource = new Map<string, Record<WebhookMetric, number>>();

/**
 * Map a boundary reason code onto the metric an operator counts by. Anything
 * unrecognised counts as a refusal rather than disappearing.
 */
export function metricForReason(reason: string): WebhookMetric {
  switch (reason) {
    case "verified":
    case "applied":
      return "accepted";
    case "already_received":
      return "duplicate";
    case "unknown_source":
      return "unknown_source";
    case "rate_limited":
      return "rate_limited";
    case "body_too_large":
      return "oversized";
    case "body_not_json":
    case "invalid_envelope":
    case "unknown_event":
    case "invalid_data":
      return "validation_failed";
    case "missing_signature":
    case "missing_timestamp":
    case "invalid_signature":
    case "stale_timestamp":
    case "no_matching_secret":
    case "secret_not_configured":
      return "signature_failed";
    default:
      return "refused";
  }
}

export function recordWebhookMetric(source: string, metric: WebhookMetric, at = new Date()): void {
  totals[metric] += 1;
  const key = (WEBHOOK_SOURCES as readonly string[]).includes(source) ? (source as WebhookSource) : "unknown";
  const row = bySource.get(key) ?? emptyTotals();
  row[metric] += 1;
  bySource.set(key, row);
  lastEventAt = at.toISOString();
}

export function webhookMetricsSnapshot(): WebhookMetricsSnapshot {
  return {
    since,
    totals: { ...totals },
    bySource: Object.fromEntries([...bySource.entries()].map(([key, row]) => [key, { ...row }])),
    lastEventAt,
  };
}

/** Test and operator seam: start counting again from now. */
export function resetWebhookMetrics(): void {
  since = new Date().toISOString();
  lastEventAt = null;
  totals = emptyTotals();
  bySource = new Map();
}
