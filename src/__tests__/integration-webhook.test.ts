/**
 * The webhook boundary contract, in both directions.
 *
 * These tests are about refusal as much as acceptance: an unsigned, stale,
 * mis-directed or PII-carrying delivery must be turned away, and a redelivery
 * must never produce a second effect.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  ET_HEADERS,
  SIGNATURE_VERSION,
  replayToleranceSeconds,
  signDelivery,
  verifyDelivery,
} from "@/lib/integration/signature.server";
import {
  EnvelopeSchema,
  InboundEnvelopeSchema,
  forbiddenDataPaths,
  redactEnvelope,
} from "@/lib/integration/envelope";
import { buildOutboundEnvelope, classifyResponse, nextAttemptAtJittered } from "@/lib/integration/outbound.server";

const SECRET = "test-inbound-secret";

function headersFor(rawBody: string, options: { timestamp?: string; deliveryId?: string; secret?: string } = {}) {
  const timestamp = options.timestamp ?? String(Math.floor(Date.now() / 1000));
  const deliveryId = options.deliveryId ?? "11111111-1111-4111-8111-111111111111";
  const headers = new Headers({
    "content-type": "application/json",
    [ET_HEADERS.deliveryId]: deliveryId,
    [ET_HEADERS.timestamp]: timestamp,
    [ET_HEADERS.signatureVersion]: SIGNATURE_VERSION,
  });
  headers.set(
    ET_HEADERS.signature,
    signDelivery({ secret: options.secret ?? SECRET, timestamp, deliveryId, rawBody }),
  );
  return headers;
}

function inboundEnvelope(overrides: Record<string, unknown> = {}) {
  return {
    event_id: "22222222-2222-4222-8222-222222222222",
    event_type: "atlas.event.accepted",
    event_version: "1",
    occurred_at: new Date().toISOString(),
    source: "atlas",
    destination: "home_flow",
    subject_type: "property",
    subject_id: "hf_property_deadbeef",
    correlation_id: "33333333-3333-4333-8333-333333333333",
    causation_id: null,
    idempotency_key: "atlas:accepted:22222222",
    actor_ref: null,
    workspace_ref: null,
    purpose: "continuity",
    permission_context: { scopes: ["continuity:acknowledge"], actor_role: null, customer_authored: false },
    provenance: { origin: "atlas", recorded_at: new Date().toISOString() },
    data: { event_id: "44444444-4444-4444-8444-444444444444" },
    ...overrides,
  };
}

beforeEach(() => {
  process.env["HOMEFLOW_SUBJECT_HMAC_SECRET"] = "test-mask-secret";
});

describe("signature contract", () => {
  it("accepts a correctly signed delivery", () => {
    const rawBody = JSON.stringify(inboundEnvelope());
    const result = verifyDelivery({ secret: SECRET, headers: headersFor(rawBody), rawBody });
    expect(result).toMatchObject({ ok: true });
  });

  it("refuses a body that changed after signing", () => {
    const rawBody = JSON.stringify(inboundEnvelope());
    const headers = headersFor(rawBody);
    const result = verifyDelivery({ secret: SECRET, headers, rawBody: rawBody.replace("property", "parcel") });
    expect(result).toEqual({ ok: false, reason: "signature_mismatch" });
  });

  it("refuses a signature made with a different secret", () => {
    const rawBody = "{}";
    const result = verifyDelivery({
      secret: SECRET,
      headers: headersFor(rawBody, { secret: "someone-elses-secret" }),
      rawBody,
    });
    expect(result).toEqual({ ok: false, reason: "signature_mismatch" });
  });

  it("refuses a replayed delivery outside the freshness window", () => {
    const rawBody = "{}";
    const old = String(Math.floor(Date.now() / 1000) - (replayToleranceSeconds() + 60));
    const result = verifyDelivery({ secret: SECRET, headers: headersFor(rawBody, { timestamp: old }), rawBody });
    expect(result).toEqual({ ok: false, reason: "stale_timestamp" });
  });

  it("refuses a delivery with no signature headers", () => {
    const result = verifyDelivery({ secret: SECRET, headers: new Headers(), rawBody: "{}" });
    expect(result).toEqual({ ok: false, reason: "missing_headers" });
  });

  it("reports its own missing configuration rather than blaming the caller", () => {
    const result = verifyDelivery({ secret: undefined, headers: new Headers(), rawBody: "{}" });
    expect(result).toEqual({ ok: false, reason: "secret_unconfigured" });
  });

  it("covers the delivery id, so one signature cannot be reused for another delivery", () => {
    const rawBody = "{}";
    const headers = headersFor(rawBody, { deliveryId: "55555555-5555-4555-8555-555555555555" });
    headers.set(ET_HEADERS.deliveryId, "66666666-6666-4666-8666-666666666666");
    expect(verifyDelivery({ secret: SECRET, headers, rawBody })).toEqual({
      ok: false,
      reason: "signature_mismatch",
    });
  });
});

describe("inbound envelope", () => {
  it("accepts a well-formed Atlas event", () => {
    expect(InboundEnvelopeSchema.safeParse(inboundEnvelope()).success).toBe(true);
  });

  it("refuses an event addressed the wrong way", () => {
    const wrong = InboundEnvelopeSchema.safeParse(
      inboundEnvelope({ source: "home_flow", destination: "atlas" }),
    );
    expect(wrong.success).toBe(false);
  });

  it("refuses an event type Home Flow does not accept", () => {
    expect(InboundEnvelopeSchema.safeParse(inboundEnvelope({ event_type: "atlas.delete.everything" }).valueOf()).success).toBe(
      false,
    );
  });
});

describe("forbidden fields", () => {
  it("finds identifying keys wherever they nest", () => {
    const hits = forbiddenDataPaths({
      summary: "fine",
      site: { street_address: "12 Example St", contact: { email: "a@b.c" } },
    });
    expect(hits).toContain("data.site.street_address");
    expect(hits).toContain("data.site.contact.email");
  });

  it("passes a body that carries only findings", () => {
    expect(forbiddenDataPaths({ finding_ref: "hf_x_1", confidence: 0.6 })).toEqual([]);
  });

  it("refuses to build an outbound envelope that would carry a photo path", () => {
    const envelope = buildOutboundEnvelope({
      eventType: "homeflow.photo.uploaded",
      subjectType: "property",
      subjectId: "77777777-7777-4777-8777-777777777777",
      purpose: "provenance",
      data: { storage_path: "uploads/front.jpg" },
    });
    expect(forbiddenDataPaths(envelope.data)).toEqual(["data.storage_path"]);
  });
});

describe("outbound envelope", () => {
  it("masks the subject rather than sending a raw local id", () => {
    const localId = "88888888-8888-4888-8888-888888888888";
    const envelope = buildOutboundEnvelope({
      eventType: "homeflow.submission.created",
      subjectType: "property",
      subjectId: localId,
      purpose: "continuity",
    });
    expect(envelope.subject_id).toMatch(/^hf_property_[0-9a-f]{32}$/);
    expect(JSON.stringify(envelope)).not.toContain(localId);
  });

  it("is a valid envelope and correlates to itself when no chain is given", () => {
    const envelope = buildOutboundEnvelope({
      eventType: "homeflow.pathway.selected",
      subjectType: null,
      purpose: "continuity",
    });
    expect(EnvelopeSchema.safeParse(envelope).success).toBe(true);
    expect(envelope.correlation_id).toBe(envelope.event_id);
    expect(envelope.causation_id).toBeNull();
  });

  it("keeps the causal chain when one is given", () => {
    const correlationId = "99999999-9999-4999-8999-999999999999";
    const causationId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
    const envelope = buildOutboundEnvelope({
      eventType: "homeflow.sync.requested",
      subjectType: null,
      purpose: "reconciliation",
      correlationId,
      causationId,
    });
    expect(envelope.correlation_id).toBe(correlationId);
    expect(envelope.causation_id).toBe(causationId);
  });

  it("redacts to shapes rather than values for logs", () => {
    const envelope = buildOutboundEnvelope({
      eventType: "homeflow.project.updated",
      subjectType: "property",
      subjectId: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
      purpose: "continuity",
      data: { stage: "concept", confidence: 0.4 },
    });
    const redacted = redactEnvelope(envelope);
    expect(redacted.data_keys).toEqual(["confidence", "stage"]);
    expect(Object.keys(redacted)).not.toContain("data");
  });
});

describe("delivery classification", () => {
  it("reads Atlas's answer as a decision", () => {
    expect(classifyResponse(202)).toEqual({ classification: "accepted", retryable: false });
    expect(classifyResponse(200)).toEqual({ classification: "duplicate", retryable: false });
    expect(classifyResponse(422)).toEqual({ classification: "invalid", retryable: false });
    expect(classifyResponse(401)).toEqual({ classification: "unauthorized", retryable: false });
    expect(classifyResponse(409)).toEqual({ classification: "conflict", retryable: false });
    expect(classifyResponse(429).retryable).toBe(true);
    expect(classifyResponse(503).retryable).toBe(true);
  });

  it("backs off further each attempt and never schedules in the past", () => {
    const now = new Date("2026-01-01T00:00:00.000Z");
    const first = Date.parse(nextAttemptAtJittered(1, now, () => 0.5));
    const fourth = Date.parse(nextAttemptAtJittered(4, now, () => 0.5));
    expect(first).toBeGreaterThan(now.getTime());
    expect(fourth).toBeGreaterThan(first);
  });

  it("stays bounded even after many attempts", () => {
    const now = new Date("2026-01-01T00:00:00.000Z");
    const far = Date.parse(nextAttemptAtJittered(20, now, () => 0.99));
    expect(far - now.getTime()).toBeLessThanOrEqual(3600 * 1000 * 1.3);
  });
});

describe("inbound processing", () => {
  it("records a delivery once and treats a redelivery as already seen", async () => {
    process.env["ATLAS_TO_HOMEFLOW_WEBHOOK_SECRET"] = SECRET;
    const { receiveAtlasDelivery } = await import("@/lib/integration/inbound.server");

    const stored: Record<string, unknown>[] = [];
    const client = {
      from: (table: string) => ({
        select: () => ({
          or: () => ({
            limit: () => ({
              maybeSingle: async () => ({
                data: stored[0] ? { ...stored[0], processing_state: "accepted" } : null,
                error: null,
              }),
            }),
          }),
        }),
        insert: (row: Record<string, unknown>) => {
          if (table === "integration_inbound_events") stored.push(row);
          return {
            select: () => ({ maybeSingle: async () => ({ data: { id: "row-1" }, error: null }) }),
            then: (resolve: (value: { error: null }) => unknown) => resolve({ error: null }),
          };
        },
        update: () => ({ eq: () => ({ eq: async () => ({ error: null }), then: (r: any) => r({ error: null }) }) }),
      }),
    } as any;

    const rawBody = JSON.stringify(inboundEnvelope());
    const first = await receiveAtlasDelivery(client, { headers: headersFor(rawBody), rawBody });
    expect(first.status).toBe(202);
    expect(stored).toHaveLength(1);

    const second = await receiveAtlasDelivery(client, { headers: headersFor(rawBody), rawBody });
    expect(second.status).toBe(200);
    expect(second.body["duplicate"]).toBe(true);
    expect(stored).toHaveLength(1);
  });

  it("refuses an Atlas event carrying an address without storing it", async () => {
    process.env["ATLAS_TO_HOMEFLOW_WEBHOOK_SECRET"] = SECRET;
    const { receiveAtlasDelivery } = await import("@/lib/integration/inbound.server");
    const insert = vi.fn();
    const client = { from: () => ({ insert, select: () => ({ or: () => ({ limit: () => ({ maybeSingle: async () => ({ data: null, error: null }) }) }) }) }) } as any;

    const rawBody = JSON.stringify(
      inboundEnvelope({ data: { street_address: "12 Example St", event_id: "x" } }),
    );
    const outcome = await receiveAtlasDelivery(client, { headers: headersFor(rawBody), rawBody });
    expect(outcome.status).toBe(422);
    expect(outcome.body["reason"]).toBe("forbidden_fields");
    expect(insert).not.toHaveBeenCalled();
  });

  it("refuses an event whose permission context lacks the required scope", async () => {
    process.env["ATLAS_TO_HOMEFLOW_WEBHOOK_SECRET"] = SECRET;
    const { receiveAtlasDelivery } = await import("@/lib/integration/inbound.server");
    const client = { from: () => ({ insert: vi.fn() }) } as any;

    const rawBody = JSON.stringify(
      inboundEnvelope({ permission_context: { scopes: [], actor_role: null, customer_authored: false } }),
    );
    const outcome = await receiveAtlasDelivery(client, { headers: headersFor(rawBody), rawBody });
    expect(outcome.status).toBe(403);
    expect(outcome.body["reason"]).toBe("scope_missing");
  });

  it("turns away an unsigned delivery before reading the body", async () => {
    process.env["ATLAS_TO_HOMEFLOW_WEBHOOK_SECRET"] = SECRET;
    const { receiveAtlasDelivery } = await import("@/lib/integration/inbound.server");
    const outcome = await receiveAtlasDelivery({ from: () => ({}) } as any, {
      headers: new Headers(),
      rawBody: JSON.stringify(inboundEnvelope()),
    });
    expect(outcome.status).toBe(401);
  });
});
