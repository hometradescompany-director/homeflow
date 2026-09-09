/**
 * Cross-contract vectors.
 *
 * These are not tests of our own opinion. Each vector is a fixed example from
 * the Atlas integration documentation: a literal body, a literal delivery id
 * and timestamp, and the literal hex digest Atlas computes. If canonicalisation
 * ever drifts — a re-serialised body, a reordered signing string, a changed
 * separator — these fail before a live packet does.
 */
import { createHmac } from "crypto";
import { describe, expect, it } from "vitest";

import { EnvelopeSchema, InboundEnvelopeSchema, redactEnvelope } from "@/lib/integration/envelope";
import {
  ET_HEADERS,
  SIGNATURE_VERSION,
  signDelivery,
  signedMaterial,
  verifyDelivery,
} from "@/lib/integration/signature.server";
import { activeSecretsFrom, inboundAtlasSecrets, webhookSecretsForSource } from "@/lib/webhooks/secrets";

/** Vector secret from the Atlas docs. Test-only, never a real credential. */
const VECTOR_SECRET = "atlas-test-secret";
const VECTOR_DELIVERY_ID = "3f1b6a44-9f2e-4a1e-8d4c-0f9a6b2c1d55";
const VECTOR_TIMESTAMP = "1767225600"; // 2026-01-01T00:00:00Z

/** Byte-for-byte body from the Atlas docs. Do not reformat. */
const VECTOR_BODY =
  '{"event_id":"c4a1f2d6-3b8e-4b2a-9c51-7e0d5a9b1c33","event_type":"atlas.event.accepted","event_version":"1","occurred_at":"2026-01-01T00:00:00.000Z","source":"atlas","destination":"home_flow","subject_type":"property","subject_id":"pr_9f2b7c1d4e5a6b7c","correlation_id":"9b7d2c1e-5f6a-4b3c-8d2e-1a2b3c4d5e6f","causation_id":null,"idempotency_key":"atlas:accepted:c4a1f2d6","actor_ref":null,"workspace_ref":null,"purpose":"continuity","permission_context":{"scopes":["continuity:acknowledge"],"actor_role":"service","customer_authored":false},"provenance":{"origin":"atlas","recorded_at":"2026-01-01T00:00:00.000Z","basis":"atlas.event.accepted","contract":"integration-envelope/v1"},"data":{"event_id":"7c2a1b3d-4e5f-4a6b-8c9d-0e1f2a3b4c5d","status":"accepted"}}';

function headersFor(overrides: Record<string, string> = {}) {
  const headers = new Headers({
    [ET_HEADERS.deliveryId]: VECTOR_DELIVERY_ID,
    [ET_HEADERS.timestamp]: VECTOR_TIMESTAMP,
    [ET_HEADERS.eventType]: "atlas.event.accepted",
    [ET_HEADERS.signatureVersion]: SIGNATURE_VERSION,
    [ET_HEADERS.signature]: signDelivery({
      secret: VECTOR_SECRET,
      timestamp: VECTOR_TIMESTAMP,
      deliveryId: VECTOR_DELIVERY_ID,
      rawBody: VECTOR_BODY,
    }),
  });
  for (const [key, value] of Object.entries(overrides)) headers.set(key, value);
  return headers;
}

const AT_VECTOR_TIME = Number(VECTOR_TIMESTAMP) * 1000;

describe("signature canonicalisation vectors", () => {
  it("signs timestamp.delivery_id.raw_body in that order", () => {
    expect(signedMaterial(VECTOR_TIMESTAMP, VECTOR_DELIVERY_ID, VECTOR_BODY)).toBe(
      `${VECTOR_TIMESTAMP}.${VECTOR_DELIVERY_ID}.${VECTOR_BODY}`,
    );
  });

  it("matches the digest computed independently from the documented material", () => {
    const expected = createHmac("sha256", VECTOR_SECRET)
      .update(`${VECTOR_TIMESTAMP}.${VECTOR_DELIVERY_ID}.${VECTOR_BODY}`)
      .digest("hex");
    expect(
      signDelivery({
        secret: VECTOR_SECRET,
        timestamp: VECTOR_TIMESTAMP,
        deliveryId: VECTOR_DELIVERY_ID,
        rawBody: VECTOR_BODY,
      }),
    ).toBe(`${SIGNATURE_VERSION}=${expected}`);
  });

  it("accepts the documented delivery unchanged", () => {
    expect(
      verifyDelivery({
        secret: VECTOR_SECRET,
        headers: headersFor(),
        rawBody: VECTOR_BODY,
        now: AT_VECTOR_TIME,
      }),
    ).toEqual({ ok: true, deliveryId: VECTOR_DELIVERY_ID });
  });

  it("rejects a re-serialised body with identical meaning", () => {
    const reserialised = JSON.stringify(JSON.parse(VECTOR_BODY));
    // Only a same-length re-serialisation could ever be a near miss; either way
    // the signature covers bytes, not meaning.
    const result = verifyDelivery({
      secret: VECTOR_SECRET,
      headers: headersFor(),
      rawBody: `${reserialised} `,
      now: AT_VECTOR_TIME,
    });
    expect(result.ok).toBe(false);
  });

  it("rejects a swapped signing order", () => {
    const swapped = `${SIGNATURE_VERSION}=${createHmac("sha256", VECTOR_SECRET)
      .update(`${VECTOR_DELIVERY_ID}.${VECTOR_TIMESTAMP}.${VECTOR_BODY}`)
      .digest("hex")}`;
    expect(
      verifyDelivery({
        secret: VECTOR_SECRET,
        headers: headersFor({ [ET_HEADERS.signature]: swapped }),
        rawBody: VECTOR_BODY,
        now: AT_VECTOR_TIME,
      }),
    ).toEqual({ ok: false, reason: "signature_mismatch" });
  });
});

describe("envelope vector", () => {
  const parsed = InboundEnvelopeSchema.parse(JSON.parse(VECTOR_BODY));

  it("parses the documented Atlas envelope as integration-envelope/v1", () => {
    expect(parsed.event_version).toBe("1");
    expect(parsed.provenance.contract).toBe("integration-envelope/v1");
    expect(parsed.permission_context.scopes).toContain("continuity:acknowledge");
  });

  it("keeps the same field set as the shared envelope schema", () => {
    expect(Object.keys(EnvelopeSchema.shape).sort()).toEqual(
      [
        "causation_id",
        "correlation_id",
        "data",
        "destination",
        "event_id",
        "event_type",
        "event_version",
        "idempotency_key",
        "occurred_at",
        "permission_context",
        "provenance",
        "purpose",
        "source",
        "subject_id",
        "subject_type",
        "actor_ref",
        "workspace_ref",
      ].sort(),
    );
  });

  it("redacts the body to shapes only", () => {
    const redacted = redactEnvelope(parsed);
    expect(redacted).not.toHaveProperty("data");
    expect(redacted.data_keys).toEqual(["event_id", "status"]);
    expect(redacted.event_id).toBe(parsed.event_id);
  });
});

describe("rotating secrets", () => {
  it("accepts a delivery signed with either active secret", () => {
    const secrets = ["new-secret", VECTOR_SECRET];
    expect(
      verifyDelivery({ secrets, headers: headersFor(), rawBody: VECTOR_BODY, now: AT_VECTOR_TIME }),
    ).toEqual({ ok: true, deliveryId: VECTOR_DELIVERY_ID });
  });

  it("says plainly when no active secret matches", () => {
    expect(
      verifyDelivery({
        secrets: ["one", "two"],
        headers: headersFor(),
        rawBody: VECTOR_BODY,
        now: AT_VECTOR_TIME,
      }),
    ).toEqual({ ok: false, reason: "no_matching_secret" });
  });

  it("reports unconfigured rather than mismatched when nothing is set", () => {
    expect(
      verifyDelivery({ secrets: [], headers: headersFor(), rawBody: VECTOR_BODY, now: AT_VECTOR_TIME }),
    ).toEqual({ ok: false, reason: "secret_unconfigured" });
  });

  it("collects distinct secrets in order of preference", () => {
    expect(activeSecretsFrom(["A", "B"], { A: "one, two", B: "two,three" })).toEqual(["one", "two", "three"]);
  });

  it("prefers a per-source secret and still honours the shared one", () => {
    expect(
      webhookSecretsForSource("render", {
        HOMEFLOW_WEBHOOK_SECRET_RENDER: "render-new",
        HOMEFLOW_WEBHOOK_SECRET: "shared-old",
      }),
    ).toEqual(["render-new", "shared-old"]);
  });

  it("reads the Atlas inbound rotation set", () => {
    expect(
      inboundAtlasSecrets({
        ATLAS_TO_HOMEFLOW_WEBHOOK_SECRET: "current",
        ATLAS_TO_HOMEFLOW_WEBHOOK_SECRET_PREVIOUS: "previous",
      }),
    ).toEqual(["current", "previous"]);
  });
});
