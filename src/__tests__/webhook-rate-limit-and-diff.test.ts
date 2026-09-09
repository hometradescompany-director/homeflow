import { beforeEach, describe, expect, it } from "vitest";

import {
  WEBHOOK_RATE_LIMITS,
  checkWebhookRateLimit,
  normaliseTenant,
  rateLimitSnapshot,
  resetWebhookRateLimits,
} from "@/lib/webhooks/rate-limit";
import { preflightWebhookRequest } from "@/lib/webhooks/preflight";
import {
  metricForReason,
  recordWebhookMetric,
  resetWebhookMetrics,
  webhookMetricsSnapshot,
} from "@/lib/webhooks/metrics";
import { diffReceiptSnapshots, type ReceiptSnapshot } from "@/lib/webhooks/diff";
import { listReplayAttempts, recordReplayAttempt, resetReplayAttempts } from "@/lib/webhooks/attempts";
import { receiptsToCsv } from "@/lib/webhooks/admin.server";

beforeEach(() => {
  resetWebhookRateLimits();
  resetWebhookMetrics();
  resetReplayAttempts();
});

describe("per-source and per-tenant rate limiting", () => {
  it("allows a source up to its allowance and then refuses", () => {
    const rule = { limit: 3, windowSeconds: 60 };
    for (let i = 0; i < 3; i += 1) {
      expect(checkWebhookRateLimit({ source: "render", tenant: "acme", now: 1_000, rule }).allowed).toBe(true);
    }
    const blocked = checkWebhookRateLimit({ source: "render", tenant: "acme", now: 1_000, rule });
    expect(blocked.allowed).toBe(false);
    expect(blocked.remaining).toBe(0);
    expect(blocked.retryAfterSeconds).toBeGreaterThan(0);
  });

  it("keeps tenants and sources in separate buckets", () => {
    const rule = { limit: 1, windowSeconds: 60 };
    expect(checkWebhookRateLimit({ source: "render", tenant: "acme", now: 0, rule }).allowed).toBe(true);
    expect(checkWebhookRateLimit({ source: "render", tenant: "acme", now: 0, rule }).allowed).toBe(false);
    expect(checkWebhookRateLimit({ source: "render", tenant: "other", now: 0, rule }).allowed).toBe(true);
    expect(checkWebhookRateLimit({ source: "supplier", tenant: "acme", now: 0, rule }).allowed).toBe(true);
  });

  it("starts a fresh window once the old one has elapsed", () => {
    const rule = { limit: 1, windowSeconds: 10 };
    expect(checkWebhookRateLimit({ source: "scheduler", now: 0, rule }).allowed).toBe(true);
    expect(checkWebhookRateLimit({ source: "scheduler", now: 5_000, rule }).allowed).toBe(false);
    expect(checkWebhookRateLimit({ source: "scheduler", now: 20_000, rule }).allowed).toBe(true);
  });

  it("normalises tenants and counts hits by source and tenant", () => {
    expect(normaliseTenant(undefined)).toBe("default");
    expect(normaliseTenant("  ACME Homes ")).toBe("acme-homes");

    const rule = { limit: 0, windowSeconds: 60 };
    checkWebhookRateLimit({ source: "render", tenant: "acme", now: 0, rule });
    checkWebhookRateLimit({ source: "render", tenant: "acme", now: 0, rule });
    const snapshot = rateLimitSnapshot();
    expect(snapshot.totalHits).toBe(2);
    expect(snapshot.hitsByKey["render:acme"]).toBe(2);
    expect(snapshot.hitsBySource["render"]).toBe(2);
    expect(snapshot.hitsByTenant["acme"]).toBe(2);
    expect(snapshot.rules["render"]).toEqual(WEBHOOK_RATE_LIMITS.render);
  });

  it("refuses at the routing layer with 429 and Retry-After before the body is read", () => {
    for (let i = 0; i < WEBHOOK_RATE_LIMITS.supplier.limit; i += 1) {
      expect(preflightWebhookRequest({ source: "supplier", contentLength: "10", tenant: "acme" })).toBeNull();
    }
    const rejected = preflightWebhookRequest({ source: "supplier", contentLength: "10", tenant: "acme" });
    expect(rejected?.status).toBe(429);
    expect(rejected?.reason).toBe("rate_limited");
    expect(rejected?.headers?.["Retry-After"]).toBeTruthy();
  });

  it("counts a rate-limit refusal on the metrics dashboard", () => {
    recordWebhookMetric("render", metricForReason("rate_limited"));
    expect(webhookMetricsSnapshot().totals.rate_limited).toBe(1);
  });

  it("still refuses oversized bodies and unknown sources before rate limiting", () => {
    expect(preflightWebhookRequest({ source: "nope", contentLength: "1" })?.reason).toBe("unknown_source");
    expect(
      preflightWebhookRequest({ source: "render", contentLength: String(1024 * 1024) })?.reason,
    ).toBe("body_too_large");
  });
});

const base: ReceiptSnapshot = {
  payloadSha256: "a".repeat(64),
  source: "render",
  eventId: "evt-1",
  event: "render.completed",
  reference: "ref-1",
  correlationId: "corr-1",
  occurredAt: "2026-08-28T00:00:00.000Z",
  processingState: "unmapped",
  processingDetail: "no handler matched",
  appliedAt: null,
};

describe("receipt diff and replay attempts", () => {
  it("reports identical bytes with a changed outcome", () => {
    const diff = diffReceiptSnapshots(base, {
      ...base,
      processingState: "applied",
      processingDetail: "applied on replay",
      appliedAt: "2026-08-28T01:00:00.000Z",
    });
    expect(diff.hashMatches).toBe(true);
    expect(diff.changed.map((change) => change.field).sort()).toEqual([
      "appliedAt",
      "processingDetail",
      "processingState",
    ]);
    expect(diff.unchanged).toContain("correlationId");
  });

  it("flags a payload hash that moved", () => {
    const diff = diffReceiptSnapshots(base, { ...base, payloadSha256: "b".repeat(64) });
    expect(diff.hashMatches).toBe(false);
    expect(diff.hashAfter).toBe("b".repeat(64));
  });

  it("keeps attempts queryable by receipt and correlation id", () => {
    recordReplayAttempt({ receiptId: "r1", before: base, after: { ...base, processingState: "applied" } });
    recordReplayAttempt({
      receiptId: "r2",
      before: { ...base, correlationId: "corr-2" },
      after: { ...base, correlationId: "corr-2" },
    });
    expect(listReplayAttempts({ receiptId: "r1" })).toHaveLength(1);
    expect(listReplayAttempts({ correlationId: "corr-2" })).toHaveLength(1);
    expect(listReplayAttempts()).toHaveLength(2);
  });
});

describe("CSV export", () => {
  it("includes receipt and attempt rows with the required columns", () => {
    const attempt = recordReplayAttempt({
      receiptId: "r1",
      before: base,
      after: { ...base, processingState: "applied", appliedAt: "2026-08-28T01:00:00.000Z" },
    });
    const csv = receiptsToCsv(
      [
        {
          id: "r1",
          source: "render",
          eventId: "evt-1",
          event: "render.completed",
          reference: null,
          correlationId: "corr-1",
          occurredAt: base.occurredAt,
          receivedAt: base.occurredAt,
          processingState: "unmapped",
          processingDetail: 'detail, with "quotes"',
          appliedAt: null,
          payloadSha256: base.payloadSha256,
          outcome: "unmapped",
          replayable: true,
          replayBlockedReason: null,
        },
      ],
      [attempt],
    );

    const lines = csv.trim().split("\n");
    expect(lines[0]).toContain("receipt_id");
    expect(lines[0]).toContain("payload_sha256");
    expect(lines[1]).toContain("r1");
    expect(lines[1]).toContain('"detail, with ""quotes"""');
    expect(lines[2]).toContain("replay_attempt");
    expect(lines[2]).toContain(attempt.attemptId);
  });
});
