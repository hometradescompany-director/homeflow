/**
 * Contract boundary — reconciled against Atlas 6ba008ec (2026-08-28).
 *
 * The request builders are exercised for real; only `fetch` is replaced, so
 * nothing crosses the network. What is asserted is the wire body Atlas would
 * receive, and it is checked against Atlas's own vendored parsers: if Atlas
 * would refuse the body, this test refuses it first.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { parseEntityRegistration } from "@/contracts/atlas-entity/v1";
import { parseEventIngest } from "@/contracts/atlas-event/v1";
import { ATLAS_KNOWLEDGE_CONTRACT, parseKnowledgeRequest } from "@/contracts/atlas-knowledge/v1";
import { ATLAS_CONTRACTS, ATLAS_ENDPOINTS } from "@/lib/atlas/contracts";

type Captured = { url: string; method: string; headers: Record<string, string>; body: Record<string, unknown> };

const captured: Captured[] = [];
const originalFetch = globalThis.fetch;

function envelope(data: unknown) {
  return new Response(JSON.stringify({ ok: true, request_id: "req-1", data }), {
    status: 200,
    headers: { "content-type": "application/json" },
  });
}

beforeEach(() => {
  captured.length = 0;
  process.env["ATLAS_SYNC_ENABLED"] = "true";
  globalThis.fetch = (async (input: unknown, init?: RequestInit) => {
    const headers = new Headers(init?.headers);
    captured.push({
      url: String(input),
      method: init?.method ?? "GET",
      headers: Object.fromEntries(headers.entries()),
      body: JSON.parse(String(init?.body ?? "{}")),
    });
    return envelope({ atlas_entity_id: "atlas-1", accepted: true, duplicate: false });
  }) as typeof fetch;
});

afterEach(() => {
  globalThis.fetch = originalFetch;
  delete process.env["ATLAS_SYNC_ENABLED"];
});

describe("Atlas contract boundary", () => {
  it("posts atlas-entity/v1 in the shape Atlas parses, with an opaque external id", async () => {
    const { buildEntityRegistration } = await import("@/lib/atlas/adapters");
    const { registerEntity } = await import("@/lib/atlas/client.server");

    const built = buildEntityRegistration({
      entityType: "property",
      externalId: "hf_property_0123456789abcdef0123456789abcdef",
      attributes: { storeys: 1, confidence: 0.6, observed_at: "2026-01-01T00:00:00.000Z" },
    });
    expect(built.ok).toBe(true);
    if (!built.ok) return;
    await registerEntity(built.request);

    const call = captured[0]!;
    expect(call.url).toBe(`https://atlas.test${ATLAS_ENDPOINTS.entities}`);
    expect(call.method).toBe("POST");
    expect(call.headers["authorization"]).toMatch(/^Bearer /);
    expect(Object.keys(call.body).sort()).toEqual([
      "atlas_entity_kind",
      "contract",
      "external_id",
      "external_type",
      "metadata",
    ]);
    expect(call.body).toMatchObject({
      contract: ATLAS_CONTRACTS.entity,
      external_type: "homeflow_property",
      atlas_entity_kind: "property",
    });
    // Atlas's own parser is the authority on whether this body is acceptable.
    expect(() => parseEntityRegistration(call.body)).not.toThrow();
  });

  it("maps Home Flow entity types onto Atlas kinds, and refuses an unmapped one", async () => {
    const { buildEntityRegistration } = await import("@/lib/atlas/adapters");
    const id = "hf_twin_element_0123456789abcdef0123456789abcdef";
    const room = buildEntityRegistration({ entityType: "twin_element", externalId: id });
    expect(room.ok && room.request.atlas_entity_kind).toBe("space");

    const unknown = buildEntityRegistration({ entityType: "room_observation", externalId: id });
    expect(unknown.ok).toBe(false);
    if (!unknown.ok) expect(unknown.problems[0]).toContain("no Atlas entity kind");
  });

  it("posts one atlas-event/v1 envelope per event, not a batch", async () => {
    const { publishEvent } = await import("@/lib/atlas/client.server");
    const { buildEventRequest } = await import("@/lib/atlas/adapters");

    const request = buildEventRequest({
      eventId: "33333333-3333-4333-8333-333333333333",
      name: "room.observation_recorded",
      occurredAt: "2026-01-01T00:00:00.000Z",
      subjectRef: "hf_room_observation_0123456789abcdef0123456789abcdef",
      sourceSequence: 7,
      payload: { statement: "Daylight arrives from one side only", confidence: 0.6 },
    });
    await publishEvent(request);

    const call = captured[0]!;
    expect(call.url).toBe(`https://atlas.test${ATLAS_ENDPOINTS.events}`);
    expect(Object.keys(call.body).sort()).toEqual([
      "atlas_entity_id",
      "contract",
      "event_id",
      "name",
      "occurred_at",
      "payload",
      "source_sequence",
      "subject_ref",
    ]);
    // The obsolete batch envelope is gone for good.
    expect(call.body["events"]).toBeUndefined();
    expect(call.body["origin"]).toBeUndefined();
    expect(call.body["idempotency_key"]).toBeUndefined();
    expect(() => parseEventIngest(call.body)).not.toThrow();
  });

  it("posts atlas-knowledge/v1 as a shape-only read Atlas will accept", async () => {
    const { askKnowledge } = await import("@/lib/atlas/client.server");
    const { buildKnowledgeRequest } = await import("@/lib/atlas/adapters");

    await askKnowledge(
      buildKnowledgeRequest({
        domain: "feng_shui",
        query: { spatial_entity: "kitchen", intended_outcome: "cooking" },
        subjectRef: "hf_twin_element_0123456789abcdef0123456789abcdef",
        limit: 10,
      }),
    );

    const call = captured[0]!;
    expect(call.url).toBe(`https://atlas.test${ATLAS_ENDPOINTS.knowledge}`);
    expect(Object.keys(call.body).sort()).toEqual([
      "contract",
      "domain",
      "limit",
      "min_review_state",
      "query",
      "subject_ref",
    ]);
    expect(call.body["contract"]).toBe(ATLAS_KNOWLEDGE_CONTRACT);
    // No invented fields survive from the old hand-authored shape.
    expect(call.body["question"]).toBeUndefined();
    expect(call.body["origin"]).toBeUndefined();
    expect(() => parseKnowledgeRequest(call.body)).not.toThrow();
  });

  it("sends nothing at all when Atlas is not configured", async () => {
    vi.resetModules();
    const base = process.env["ATLAS_BASE_URL"];
    delete process.env["ATLAS_BASE_URL"];
    const { publishEvent, atlasSyncEnabled } = await import("@/lib/atlas/client.server");
    expect(atlasSyncEnabled()).toBe(false);
    const result = await publishEvent({
      contract: "atlas-event/v1",
      event_id: "33333333-3333-4333-8333-333333333333",
      name: "room.identified",
      occurred_at: "2026-01-01T00:00:00.000Z",
      subject_ref: null,
      atlas_entity_id: null,
      source_sequence: null,
      payload: {},
    });
    expect(result).toMatchObject({ ok: false, retryable: false });
    expect(captured).toHaveLength(0);
    process.env["ATLAS_BASE_URL"] = base!;
  });

  it("reads Atlas's gateway envelope rather than assuming a bare body", async () => {
    globalThis.fetch = (async () =>
      new Response(JSON.stringify({ atlas_entity_id: "atlas-9" }), {
        status: 200,
        headers: { "content-type": "application/json" },
      })) as typeof fetch;
    vi.resetModules();
    const { registerEntity } = await import("@/lib/atlas/client.server");
    const result = await registerEntity({
      contract: "atlas-entity/v1",
      external_type: "homeflow_property",
      external_id: "hf_property_0123456789abcdef0123456789abcdef",
      atlas_entity_kind: "property",
      metadata: {},
    });
    expect(result).toMatchObject({ ok: false, stage: "contract" });
  });
});
