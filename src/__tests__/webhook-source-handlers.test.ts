/**
 * The vendor webhook boundary, end to end but without a network or a database.
 *
 * A fake client stands in for Supabase so the ordering that matters — refuse
 * before recording, record before applying, never apply twice — can be
 * asserted directly rather than inferred.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

import { clearWebhookAlertHooks, onWebhookAlert, type WebhookAlert } from "@/lib/webhooks/log.server";
import { MAX_WEBHOOK_BODY_BYTES, parseWebhookDelivery } from "@/lib/webhooks/payloads";
import { receiveVendorWebhook } from "@/lib/webhooks/receive.server";
import { REPLAY_WINDOW_SECONDS, signPayload } from "@/lib/webhooks/verify.server";

const SECRET = "s".repeat(64);
const NOW = 1_800_000_000_000;
const NOW_SECONDS = Math.floor(NOW / 1000);

type Receipt = { id: string; source: string; event_id: string; processing_state: string; processing_detail?: string };

/** Minimal stand-in for the one table this boundary writes to. */
function fakeClient(rows: Receipt[] = []) {
  const state = { rows, inserts: 0, updates: 0 };
  const client = {
    from(table: string) {
      expect(table).toBe("webhook_receipts");
      return {
        insert(values: Record<string, unknown>) {
          state.inserts += 1;
          const clash = state.rows.some(
            (row) => row.source === values["source"] && row.event_id === values["event_id"],
          );
          return {
            select: () => ({
              single: async () => {
                if (clash) return { data: null, error: { code: "23505", message: "duplicate key" } };
                const row: Receipt = {
                  id: `receipt-${state.rows.length + 1}`,
                  source: values["source"] as string,
                  event_id: values["event_id"] as string,
                  processing_state: "accepted",
                };
                state.rows.push(row);
                return { data: { id: row.id }, error: null };
              },
            }),
          };
        },
        update(values: Record<string, unknown>) {
          state.updates += 1;
          return {
            eq: async (_column: string, id: string) => {
              const row = state.rows.find((candidate) => candidate.id === id);
              if (row) {
                row.processing_state = values["processing_state"] as string;
                row.processing_detail = values["processing_detail"] as string;
              }
              return { error: null };
            },
          };
        },
      };
    },
  };
  return { client: client as never, state };
}

function signed(body: string, atSeconds = NOW_SECONDS) {
  const timestamp = String(atSeconds);
  return { rawBody: body, timestamp, signature: signPayload(SECRET, timestamp, body) };
}

const renderBody = (overrides: Record<string, unknown> = {}) =>
  JSON.stringify({
    event_id: "render-evt-0001",
    event: "render.completed",
    occurred_at: "2026-08-28T00:00:00.000Z",
    reference: "11111111-2222-3333-4444-555555555555",
    correlation_id: "walk-77",
    data: { image_url: "https://cdn.example.com/render.png", room: "kitchen" },
    ...overrides,
  });

describe("vendor webhook payload contracts", () => {
  it("accepts each source's own events and refuses another source's", () => {
    const supplier = parseWebhookDelivery("supplier", {
      event_id: "sup-0001",
      event: "supplier.price.updated",
      occurred_at: "2026-08-28T00:00:00Z",
      data: { sku: "TILE-9", price: 42.5, currency: "AUD" },
    });
    expect(supplier.ok).toBe(true);

    const crossed = parseWebhookDelivery("render", {
      event_id: "sup-0001",
      event: "supplier.price.updated",
      occurred_at: "2026-08-28T00:00:00Z",
      data: { sku: "TILE-9", price: 42.5, currency: "AUD" },
    });
    expect(crossed).toMatchObject({ ok: false, reason: "unknown_event" });
  });

  it("names the missing field when event data is wrong", () => {
    const result = parseWebhookDelivery("supplier", {
      event_id: "sup-0002",
      event: "supplier.price.updated",
      occurred_at: "2026-08-28T00:00:00Z",
      data: { sku: "TILE-9", price: -1, currency: "AUD" },
    });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.reason).toBe("invalid_data");
      expect(result.problems.join(" ")).toContain("data.price");
    }
  });

  it("refuses an event id that is missing or too short", () => {
    expect(parseWebhookDelivery("render", { event: "render.failed", occurred_at: "2026-08-28T00:00:00Z" })).toMatchObject(
      { ok: false, reason: "invalid_envelope" },
    );
    const short = parseWebhookDelivery("render", {
      event_id: "abc",
      event: "render.failed",
      occurred_at: "2026-08-28T00:00:00Z",
      data: { reason: "gateway timeout" },
    });
    expect(short.ok).toBe(false);
  });

  it("refuses a non-https render image", () => {
    const result = parseWebhookDelivery("render", JSON.parse(renderBody({ data: { image_url: "http://x/y.png" } })));
    expect(result).toMatchObject({ ok: false, reason: "invalid_data" });
  });
});

describe("vendor webhook receiver", () => {
  beforeEach(() => {
    clearWebhookAlertHooks();
    vi.spyOn(console, "info").mockImplementation(() => {});
    vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.spyOn(console, "error").mockImplementation(() => {});
  });

  it("accepts a signed delivery once and ignores the redelivery", async () => {
    const { client, state } = fakeClient();
    const apply = vi.fn(async () => ({ state: "applied", detail: "attached" }));
    const delivery = signed(renderBody());

    const first = await receiveVendorWebhook(client, {
      source: "render",
      secret: SECRET,
      now: NOW,
      apply,
      ...delivery,
    });
    expect(first.status).toBe(202);
    expect(first.body).toMatchObject({ accepted: true, duplicate: false, handling: "applied" });

    const second = await receiveVendorWebhook(client, {
      source: "render",
      secret: SECRET,
      now: NOW,
      apply,
      ...delivery,
    });
    expect(second.status).toBe(200);
    expect(second.body).toMatchObject({ accepted: true, duplicate: true });
    expect(apply).toHaveBeenCalledTimes(1);
    expect(state.rows).toHaveLength(1);
  });

  it("treats a resent event id as the same event even when the body differs", async () => {
    const { client } = fakeClient();
    const apply = vi.fn(async () => ({ state: "applied", detail: "attached" }));
    await receiveVendorWebhook(client, { source: "render", secret: SECRET, now: NOW, apply, ...signed(renderBody()) });

    const rephrased = renderBody({ data: { image_url: "https://cdn.example.com/other.png" } });
    const again = await receiveVendorWebhook(client, {
      source: "render",
      secret: SECRET,
      now: NOW,
      apply,
      ...signed(rephrased),
    });
    expect(again.status).toBe(200);
    expect(apply).toHaveBeenCalledTimes(1);
  });

  it("refuses an unknown source before reading anything else", async () => {
    const { client, state } = fakeClient();
    const outcome = await receiveVendorWebhook(client, {
      source: "invoicing",
      secret: SECRET,
      now: NOW,
      rawBody: renderBody(),
      signature: null,
      timestamp: null,
    });
    expect(outcome.status).toBe(404);
    expect(outcome.body).toEqual({ accepted: false, reason: "unknown_source" });
    expect(state.inserts).toBe(0);
  });

  it("enforces the size cap by declared length and by actual bytes", async () => {
    const { client, state } = fakeClient();
    const declared = await receiveVendorWebhook(client, {
      source: "render",
      secret: SECRET,
      now: NOW,
      contentLength: String(MAX_WEBHOOK_BODY_BYTES + 1),
      ...signed(renderBody()),
    });
    expect(declared.status).toBe(413);
    expect(declared.body).toMatchObject({ reason: "body_too_large", max_body_bytes: MAX_WEBHOOK_BODY_BYTES });

    const huge = renderBody({ data: { image_url: `https://cdn.example.com/${"p".repeat(MAX_WEBHOOK_BODY_BYTES)}.png` } });
    const actual = await receiveVendorWebhook(client, {
      source: "render",
      secret: SECRET,
      now: NOW,
      contentLength: "10",
      ...signed(huge),
    });
    expect(actual.status).toBe(413);
    expect(state.inserts).toBe(0);
  });

  it("returns the exact status for each signature failure", async () => {
    const { client } = fakeClient();
    const base = { source: "render", now: NOW, ...signed(renderBody()) };

    await expect(receiveVendorWebhook(client, { ...base, secret: undefined, env: {} })).resolves.toMatchObject({
      status: 503,
      body: { accepted: false, reason: "unconfigured" },
    });
    await expect(
      receiveVendorWebhook(client, { ...base, secret: SECRET, signature: null }),
    ).resolves.toMatchObject({ status: 401, body: { reason: "missing_signature" } });
    await expect(
      receiveVendorWebhook(client, { ...base, secret: SECRET, timestamp: null }),
    ).resolves.toMatchObject({ status: 401, body: { reason: "missing_timestamp" } });
    await expect(
      receiveVendorWebhook(client, { ...base, secret: SECRET, signature: "f".repeat(64) }),
    ).resolves.toMatchObject({ status: 401, body: { reason: "bad_signature" } });
  });

  it("refuses a delivery signed outside the replay window, in either direction", async () => {
    const { client, state } = fakeClient();
    const stale = signed(renderBody(), NOW_SECONDS - REPLAY_WINDOW_SECONDS - 1);
    await expect(
      receiveVendorWebhook(client, { source: "render", secret: SECRET, now: NOW, ...stale }),
    ).resolves.toMatchObject({ status: 401, body: { reason: "stale_timestamp" } });

    const future = signed(renderBody(), NOW_SECONDS + REPLAY_WINDOW_SECONDS + 1);
    await expect(
      receiveVendorWebhook(client, { source: "render", secret: SECRET, now: NOW, ...future }),
    ).resolves.toMatchObject({ status: 401, body: { reason: "stale_timestamp" } });

    const edge = signed(renderBody(), NOW_SECONDS - REPLAY_WINDOW_SECONDS);
    await expect(
      receiveVendorWebhook(
        client,
        { source: "render", secret: SECRET, now: NOW, apply: async () => ({ state: "applied", detail: "ok" }), ...edge },
      ),
    ).resolves.toMatchObject({ status: 202 });
    expect(state.inserts).toBe(1);
  });

  it("reports 400 for non-JSON and 422 with problems for a bad envelope", async () => {
    const { client, state } = fakeClient();
    await expect(
      receiveVendorWebhook(client, { source: "render", secret: SECRET, now: NOW, ...signed("not json") }),
    ).resolves.toMatchObject({ status: 400, body: { reason: "body_not_json" } });

    const outcome = await receiveVendorWebhook(client, {
      source: "render",
      secret: SECRET,
      now: NOW,
      ...signed(JSON.stringify({ event_id: "render-evt-9", event: "render.completed", occurred_at: "nope", data: {} })),
    });
    expect(outcome.status).toBe(422);
    expect(outcome.body["reason"]).toBe("invalid_envelope");
    expect(Array.isArray(outcome.body["problems"])).toBe(true);
    expect(state.inserts).toBe(0);
  });

  it("keeps the receipt and answers 500 when handling fails, so a retry is safe", async () => {
    const { client, state } = fakeClient();
    const apply = vi.fn(async () => {
      throw new Error("property is gone");
    });
    const outcome = await receiveVendorWebhook(client, {
      source: "render",
      secret: SECRET,
      now: NOW,
      apply,
      ...signed(renderBody()),
    });
    expect(outcome.status).toBe(500);
    expect(outcome.body).toEqual({ accepted: false, reason: "handling_failed" });
    expect(state.rows[0]).toMatchObject({ processing_state: "refused", processing_detail: "property is gone" });
  });

  it("alerts on refusals with source, time and correlation, and never on success", async () => {
    const alerts: WebhookAlert[] = [];
    onWebhookAlert((alert) => alerts.push(alert));
    const { client } = fakeClient();

    await receiveVendorWebhook(client, {
      source: "render",
      secret: SECRET,
      now: NOW,
      ...signed(renderBody({ data: { image_url: "http://insecure/x.png" } })),
    });
    await receiveVendorWebhook(client, {
      source: "render",
      secret: SECRET,
      now: NOW,
      apply: async () => ({ state: "applied", detail: "ok" }),
      ...signed(renderBody()),
    });

    expect(alerts).toHaveLength(1);
    expect(alerts[0]).toMatchObject({ source: "render", reasonCode: "invalid_data", correlationId: "walk-77" });
    expect(alerts[0]?.at).toMatch(/^\d{4}-\d{2}-\d{2}T/);
  });

  it("survives an alert hook that throws", async () => {
    onWebhookAlert(() => {
      throw new Error("pager is down");
    });
    const { client } = fakeClient();
    await expect(
      receiveVendorWebhook(client, { source: "render", secret: SECRET, now: NOW, ...signed(renderBody()), signature: null }),
    ).resolves.toMatchObject({ status: 401 });
  });
});
