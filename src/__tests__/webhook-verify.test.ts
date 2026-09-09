import { describe, expect, it } from "vitest";

import {
  REPLAY_WINDOW_SECONDS,
  signPayload,
  statusForFailure,
  verifyWebhook,
} from "@/lib/webhooks/verify.server";

const SECRET = "a".repeat(64);
const BODY = JSON.stringify({ event: "render.completed", occurred_at: "2026-08-28T00:00:00.000Z", data: {} });

function signedAt(seconds: number) {
  const timestamp = String(seconds);
  return { timestamp, signature: signPayload(SECRET, timestamp, BODY) };
}

describe("inbound webhook verification", () => {
  const now = 1_800_000_000_000;
  const nowSeconds = Math.floor(now / 1000);

  it("accepts a correctly signed, fresh request", () => {
    const { timestamp, signature } = signedAt(nowSeconds);
    expect(verifyWebhook({ secret: SECRET, source: "render", rawBody: BODY, signature, timestamp, now })).toEqual({
      ok: true,
      source: "render",
    });
  });

  it("accepts the sha256= prefixed form", () => {
    const { timestamp, signature } = signedAt(nowSeconds);
    const result = verifyWebhook({
      secret: SECRET,
      source: "render",
      rawBody: BODY,
      signature: `sha256=${signature}`,
      timestamp,
      now,
    });
    expect(result.ok).toBe(true);
  });

  it("refuses a body that changed after signing", () => {
    const { timestamp, signature } = signedAt(nowSeconds);
    const result = verifyWebhook({
      secret: SECRET,
      source: "render",
      rawBody: `${BODY} `,
      signature,
      timestamp,
      now,
    });
    expect(result).toEqual({ ok: false, reason: "bad_signature" });
  });

  it("refuses a replayed request outside the window", () => {
    const { timestamp, signature } = signedAt(nowSeconds - REPLAY_WINDOW_SECONDS - 1);
    expect(verifyWebhook({ secret: SECRET, source: "render", rawBody: BODY, signature, timestamp, now })).toEqual({
      ok: false,
      reason: "stale_timestamp",
    });
  });

  it("names missing headers and an unset secret distinctly", () => {
    const { timestamp, signature } = signedAt(nowSeconds);
    expect(
      verifyWebhook({ secret: undefined, source: "render", rawBody: BODY, signature, timestamp, now }),
    ).toEqual({ ok: false, reason: "unconfigured" });
    expect(
      verifyWebhook({ secret: SECRET, source: "render", rawBody: BODY, signature: null, timestamp, now }),
    ).toEqual({ ok: false, reason: "missing_signature" });
    expect(
      verifyWebhook({ secret: SECRET, source: "render", rawBody: BODY, signature, timestamp: null, now }),
    ).toEqual({ ok: false, reason: "missing_timestamp" });
  });

  it("reports 503 only for an unset secret, 401 otherwise", () => {
    expect(statusForFailure("unconfigured")).toBe(503);
    expect(statusForFailure("bad_signature")).toBe(401);
    expect(statusForFailure("stale_timestamp")).toBe(401);
  });
});
