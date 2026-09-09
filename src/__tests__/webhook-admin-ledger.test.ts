/**
 * The operator side of the webhook boundary: browsing receipts, counting
 * outcomes, refusing an unsafe replay, and turning a caller away before the
 * body is read.
 */
import { describe, expect, it, beforeEach, vi } from "vitest";

import { preflightWebhookRequest } from "@/lib/webhooks/preflight";
import { MAX_WEBHOOK_BODY_BYTES } from "@/lib/webhooks/payloads";
import { receiptReplayEligibility } from "@/lib/webhooks/replay";
import {
  metricForReason,
  recordWebhookMetric,
  resetWebhookMetrics,
  webhookMetricsSnapshot,
} from "@/lib/webhooks/metrics";
import { listWebhookReceipts, payloadHash, replayWebhookReceipt } from "@/lib/webhooks/admin.server";

const NOW = Date.parse("2026-08-28T12:00:00.000Z");

function ledgerClient(rows: Record<string, unknown>[]) {
  return {
    from() {
      const builder: any = {
        select: () => builder,
        order: () => builder,
        limit: () => Promise.resolve({ data: rows, error: null }),
        eq: () => builder,
        gte: () => builder,
        lte: () => builder,
      };
      return builder;
    },
  } as any;
}

const applied = {
  id: "r1",
  source: "supplier",
  event_id: "evt-applied-1",
  event_name: "supplier.price.updated",
  reference: "sku-1",
  correlation_id: "corr-1",
  occurred_at: "2026-08-28T11:00:00.000Z",
  received_at: "2026-08-28T11:00:01.000Z",
  processing_state: "applied",
  processing_detail: "price stored",
  applied_at: "2026-08-28T11:00:02.000Z",
  payload: { sku: "sku-1", price: 10, currency: "AUD" },
};

const refused = {
  ...applied,
  id: "r2",
  event_id: "evt-refused-2",
  processing_state: "refused",
  processing_detail: "handler threw",
  applied_at: null,
};

describe("receipt ledger", () => {
  it("reports outcome, payload hash and correlation id per receipt", async () => {
    const rows = await listWebhookReceipts(ledgerClient([applied, refused]), {}, NOW);
    expect(rows.map((row) => row.outcome)).toEqual(["applied", "refused"]);
    expect(rows[0]!.correlationId).toBe("corr-1");
    expect(rows[0]!.payloadSha256).toMatch(/^[0-9a-f]{64}$/);
    expect(rows[0]!.replayable).toBe(false);
    expect(rows[0]!.replayBlockedReason).toBe("already_applied");
    expect(rows[1]!.replayable).toBe(true);
  });

  it("filters by outcome", async () => {
    const rows = await listWebhookReceipts(ledgerClient([applied, refused]), { outcome: "refused" }, NOW);
    expect(rows).toHaveLength(1);
    expect(rows[0]!.eventId).toBe("evt-refused-2");
  });

  it("hashes payloads independently of key order", () => {
    expect(payloadHash({ a: 1, b: [2, { c: 3 }] })).toBe(payloadHash({ b: [2, { c: 3 }], a: 1 }));
    expect(payloadHash({ a: 1 })).not.toBe(payloadHash({ a: 2 }));
  });
});

describe("replay eligibility", () => {
  it("refuses an already applied receipt", () => {
    expect(
      receiptReplayEligibility(
        { processingState: "applied", appliedAt: applied.applied_at, receivedAt: applied.received_at },
        { now: NOW },
      ),
    ).toEqual({ ok: false, reason: "already_applied" });
  });

  it("refuses a receipt older than the replay window", () => {
    expect(
      receiptReplayEligibility(
        { processingState: "refused", appliedAt: null, receivedAt: "2026-08-20T00:00:00.000Z" },
        { now: NOW },
      ),
    ).toEqual({ ok: false, reason: "outside_replay_window" });
  });

  it("allows a fresh unapplied receipt", () => {
    expect(
      receiptReplayEligibility(
        { processingState: "refused", appliedAt: null, receivedAt: refused.received_at },
        { now: NOW },
      ),
    ).toEqual({ ok: true });
  });
});

function replayClient(row: Record<string, unknown> | null, claimRows: { id: string }[]) {
  const updates: Record<string, unknown>[] = [];
  const client = {
    from() {
      const builder: any = {
        select: () => builder,
        eq: () => builder,
        is: () => builder,
        neq: () => builder,
        maybeSingle: () => Promise.resolve({ data: row, error: null }),
        update(values: Record<string, unknown>) {
          updates.push(values);
          const chain: any = {
            eq: () => chain,
            is: () => chain,
            neq: () => chain,
            select: () => Promise.resolve({ data: claimRows, error: null }),
            then: (resolve: (value: unknown) => unknown) => resolve({ data: null, error: null }),
          };
          return chain;
        },
      };
      return builder;
    },
  } as any;
  return { client, updates };
}

describe("manual replay", () => {
  it("re-runs handling for a fresh unapplied receipt", async () => {
    const { client, updates } = replayClient(refused, [{ id: "r2" }]);
    const apply = vi.fn(async () => ({ state: "applied", detail: "replayed" }));
    const result = await replayWebhookReceipt(client, "r2", { now: NOW, apply });
    expect(result).toMatchObject({ ok: true, state: "applied" });
    expect(apply).toHaveBeenCalledTimes(1);
    expect(updates.at(-1)).toMatchObject({ processing_state: "applied" });
  });

  it("refuses to apply the same receipt twice when the claim is lost", async () => {
    const { client } = replayClient(refused, []);
    const apply = vi.fn(async () => ({ state: "applied", detail: "should not run" }));
    const result = await replayWebhookReceipt(client, "r2", { now: NOW, apply });
    expect(result).toEqual({ ok: false, reason: "already_applied" });
    expect(apply).not.toHaveBeenCalled();
  });

  it("never claims a receipt that was already applied", async () => {
    const { client } = replayClient(applied, [{ id: "r1" }]);
    const apply = vi.fn();
    const result = await replayWebhookReceipt(client, "r1", { now: NOW, apply });
    expect(result).toEqual({ ok: false, reason: "already_applied" });
    expect(apply).not.toHaveBeenCalled();
  });
});

describe("routing-layer size enforcement", () => {
  it("returns the exact 413 response without reading the body", () => {
    const rejected = preflightWebhookRequest({
      source: "render",
      contentLength: String(MAX_WEBHOOK_BODY_BYTES + 1),
    });
    expect(rejected).toEqual({
      status: 413,
      reason: "body_too_large",
      body: { accepted: false, reason: "body_too_large", max_body_bytes: MAX_WEBHOOK_BODY_BYTES },
    });
  });

  it("refuses an unknown source before the body is read", async () => {
    const request = new Request("http://localhost/api/public/webhooks/nope", {
      method: "POST",
      body: "{}",
    });
    const read = vi.spyOn(request, "text");
    const rejected = preflightWebhookRequest({
      source: "nope",
      contentLength: request.headers.get("content-length"),
    });
    expect(rejected).toMatchObject({ status: 404, reason: "unknown_source" });
    expect(read).not.toHaveBeenCalled();
  });

  it("lets a body inside the cap through", () => {
    expect(preflightWebhookRequest({ source: "render", contentLength: "512" })).toBeNull();
    expect(preflightWebhookRequest({ source: "render", contentLength: null })).toBeNull();
  });
});

describe("processing metrics", () => {
  beforeEach(() => resetWebhookMetrics());

  it("maps reason codes onto operator counters", () => {
    expect(metricForReason("verified")).toBe("accepted");
    expect(metricForReason("already_received")).toBe("duplicate");
    expect(metricForReason("invalid_data")).toBe("validation_failed");
    expect(metricForReason("invalid_signature")).toBe("signature_failed");
    expect(metricForReason("body_too_large")).toBe("oversized");
    expect(metricForReason("handling_failed")).toBe("refused");
  });

  it("counts per source and in total", () => {
    recordWebhookMetric("render", "accepted");
    recordWebhookMetric("render", "duplicate");
    recordWebhookMetric("supplier", "signature_failed");
    const snapshot = webhookMetricsSnapshot();
    expect(snapshot.totals.accepted).toBe(1);
    expect(snapshot.totals.duplicate).toBe(1);
    expect(snapshot.totals.signature_failed).toBe(1);
    expect(snapshot.bySource.render?.accepted).toBe(1);
    expect(snapshot.bySource.supplier?.signature_failed).toBe(1);
    expect(snapshot.lastEventAt).not.toBeNull();
  });
});
