/**
 * Regression guard: the request builders never carry identity, and the wire
 * shapes stay byte-for-byte what Atlas publishes.
 *
 * "Byte-for-byte" here means the serialised request: exactly these keys, in
 * this order, and nothing extra. A new field invented locally, or a key
 * quietly renamed, fails here rather than at Atlas's privacy gate.
 */
import { describe, expect, it } from "vitest";

import { buildEntityRegistration, buildEventRequest, buildKnowledgeRequest, FORBIDDEN_WIRE_FIELDS } from "@/lib/atlas/adapters";

const MASKED_ID = "hf_property_0123456789abcdef0123456789abcdef";
const EVENT_ID = "6f1f2d5a-3b7c-4e88-9a1a-2f0c5d7e91aa";

/** The things a homeowner would never expect to leave their own property record. */
const IDENTIFYING_ATTRIBUTES: Record<string, unknown> = {
  address: "12 Grevillea Street, Toowong",
  street_address: "12 Grevillea Street",
  coordinates: { lat: -27.4848, lng: 152.9931 },
  latitude: -27.4848,
  longitude: 152.9931,
  photo: "property-evidence/front.jpg",
  photo_url: "https://example.com/front.jpg",
  owner: "Example Owner",
  owner_id: "8c9d1f3a-1111-4222-8333-444455556666",
  name: "Example",
  full_name: "Example Owner",
  email: "operator@example.test",
  phone: "0400 111 222",
  property_id: "8c9d1f3a-1111-4222-8333-444455556666",
  user_id: "8c9d1f3a-1111-4222-8333-444455556666",
};

function serialisedKeys(value: unknown): string[] {
  return Object.keys(JSON.parse(JSON.stringify(value)) as Record<string, unknown>);
}

describe("Atlas request builders refuse identity", () => {
  it("drops every forbidden attribute from an entity registration", () => {
    const built = buildEntityRegistration({
      entityType: "property",
      externalId: MASKED_ID,
      attributes: { ...IDENTIFYING_ATTRIBUTES, storeys: 2, roof_form: "gable" },
    });
    expect(built.ok).toBe(true);
    if (!built.ok) return;

    const wire = JSON.stringify(built.request);
    for (const forbidden of FORBIDDEN_WIRE_FIELDS) {
      expect(Object.keys(built.request.metadata)).not.toContain(forbidden);
    }
    for (const value of ["Grevillea", "operator@example.test", "0400", "front.jpg", "-27.4848"]) {
      expect(wire).not.toContain(value);
    }
    // The descriptive, non-identifying detail is exactly what should survive.
    expect(built.request.metadata).toMatchObject({ storeys: 2, roof_form: "gable" });
  });

  it("keeps the entity registration shape byte-for-byte", () => {
    const built = buildEntityRegistration({
      entityType: "twin_element",
      externalId: MASKED_ID,
      attributes: { kind: "room" },
    });
    expect(built.ok).toBe(true);
    if (!built.ok) return;
    expect(serialisedKeys(built.request)).toEqual([
      "contract",
      "external_type",
      "external_id",
      "atlas_entity_kind",
      "metadata",
    ]);
    expect(built.request.contract).toBe("atlas-entity/v1");
    expect(built.request.atlas_entity_kind).toBe("space");
  });

  it("keeps the event envelope shape byte-for-byte and free of identity", () => {
    const event = buildEventRequest({
      eventId: EVENT_ID,
      name: "home_flow.observation_recorded",
      occurredAt: "2026-08-28T02:00:00.000Z",
      subjectRef: MASKED_ID,
      atlasEntityId: null,
      sourceSequence: 4,
      payload: { observation_kind: "light", subject_entity_type: "room_observation" },
    });
    expect(serialisedKeys(event)).toEqual([
      "contract",
      "event_id",
      "name",
      "occurred_at",
      "subject_ref",
      "atlas_entity_id",
      "source_sequence",
      "payload",
    ]);
    expect(event.contract).toBe("atlas-event/v1");
    // `name` is the contract's own event name; the rule applies to the body,
    // where Home Flow chooses the keys.
    for (const forbidden of FORBIDDEN_WIRE_FIELDS) {
      expect(Object.keys(event.payload)).not.toContain(forbidden);
    }
  });

  it("keeps the knowledge request shape byte-for-byte and asks nothing about the owner", () => {
    const request = buildKnowledgeRequest({
      domain: "feng_shui",
      query: { spatial_entity: "kitchen", orientation: "north" },
      subjectRef: MASKED_ID,
      limit: 10,
    });
    expect(serialisedKeys(request)).toEqual([
      "contract",
      "domain",
      "query",
      "min_review_state",
      "subject_ref",
      "limit",
    ]);
    expect(serialisedKeys(request.query)).toEqual(["spatial_entity", "orientation"]);
    const wire = JSON.stringify(request);
    for (const forbidden of FORBIDDEN_WIRE_FIELDS) {
      expect(wire).not.toContain(`"${forbidden}"`);
    }
  });

  it("refuses a local kind Atlas does not register rather than guessing one", () => {
    const built = buildEntityRegistration({ entityType: "room_observation", externalId: MASKED_ID });
    expect(built.ok).toBe(false);
  });
});
