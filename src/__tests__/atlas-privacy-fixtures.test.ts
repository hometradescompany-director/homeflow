/**
 * Phase 2C — privacy boundary.
 *
 * One fixture carries every identifying thing Home Flow holds. It is pushed
 * through the real outbound path and the final Atlas-bound request body is
 * searched for each value verbatim. Nothing is asserted about intent; only
 * about what would actually leave the building.
 */
import { describe, expect, it } from "vitest";

import { scrubForAtlas } from "@/lib/atlas/subject-ref.server";
import { toAtlasEvent } from "@/lib/atlas/outbox.server";
import { validateOutboundEvent } from "@/lib/atlas/validate.server";

const PROPERTY = "11111111-1111-1111-1111-111111111111";
const OWNER = "44444444-4444-4444-4444-444444444444";
const EVENT = "33333333-3333-4333-8333-333333333333";
const ELEMENT = "22222222-2222-2222-2222-222222222222";

const SECRETS = {
  address: "12 Example Street, Brisbane QLD 4000",
  latitude: -27.4698,
  longitude: 153.0251,
  ownerId: OWNER,
  guestToken: "55555555-5555-5555-5555-555555555555",
  shareToken: "sh_9f2c8a1b4d6e",
  email: "jarrod@hometradesco.com",
  phone: "+61 400 123 456",
  notes: "Spare key is under the pot by the back door",
  storagePath: `${PROPERTY}/street_view/front-1.jpg`,
  url: "https://signed.test/room-photos/front-1.jpg?token=abc",
  propertyId: PROPERTY,
};

const fixturePayload = {
  statement: "Daylight arrives from one side only",
  formatted_address: SECRETS.address,
  address: SECRETS.address,
  place_id: "ChIJ_place",
  latitude: SECRETS.latitude,
  longitude: SECRETS.longitude,
  owner_id: SECRETS.ownerId,
  guest_token: SECRETS.guestToken,
  share_token: SECRETS.shareToken,
  email: SECRETS.email,
  phone: SECRETS.phone,
  notes: SECRETS.notes,
  storage_path: SECRETS.storagePath,
  url: SECRETS.url,
  property_id: PROPERTY,
  source_evidence_id: ELEMENT,
  nested: {
    homeowner: { email: SECRETS.email, phone: SECRETS.phone, notes: SECRETS.notes },
    photos: [{ storage_path: SECRETS.storagePath, signed_url: SECRETS.url }],
  },
  confidence: 0.6,
  parent_entity_id: ELEMENT,
};

const queuedRow = {
  id: "row-1",
  event_id: EVENT,
  property_id: PROPERTY,
  subject_entity_type: "room_observation",
  subject_entity_id: ELEMENT,
  event_name: "room.observation_recorded",
  occurred_at: "2026-01-01T00:00:00.000Z",
  payload: fixturePayload,
  source_sequence: 7,
  attempts: 0,
};

describe("Atlas privacy boundary", () => {
  it("leaves none of the identifying fixture values in the Atlas-bound request", () => {
    const wire = JSON.stringify(toAtlasEvent(queuedRow));
    for (const [name, value] of Object.entries(SECRETS)) {
      expect(wire, `${name} leaked`).not.toContain(String(value));
    }
    // Raw local ids are gone too, in every form.
    for (const id of [PROPERTY, OWNER, ELEMENT]) {
      expect(wire).not.toContain(id);
    }
  });

  it("keeps the non-identifying observation and masks ids as stable references", () => {
    const event = toAtlasEvent(queuedRow);
    expect(event.payload["statement"]).toBe("Daylight arrives from one side only");
    expect(event.payload["property_ref"]).toMatch(/^hf_property_[0-9a-f]{32}$/);
    expect(event.payload["source_evidence_ref"]).toMatch(/^hf_property_evidence_[0-9a-f]{32}$/);
    expect(event.subject_ref).toMatch(/^hf_room_observation_[0-9a-f]{32}$/);
    expect(event.payload["parent_ref"]).toMatch(/^hf_twin_element_[0-9a-f]{32}$/);
    // Same subject, same reference — Atlas can reconcile without knowing who it is.
    expect(toAtlasEvent(queuedRow).subject_ref).toBe(event.subject_ref);
  });

  it("passes its own validator, and the raw fixture does not", () => {
    expect(validateOutboundEvent(toAtlasEvent(queuedRow))).toEqual({ ok: true });

    const unscrubbed = { ...toAtlasEvent(queuedRow), payload: fixturePayload };
    const result = validateOutboundEvent(unscrubbed);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.problems.join(" ")).toMatch(/email address|url|coordinate|raw uuid|street address/);
    }
  });

  it("refuses an event whose subject was not masked", () => {
    const result = validateOutboundEvent({ ...toAtlasEvent(queuedRow), subject_ref: PROPERTY });
    expect(result.ok).toBe(false);
  });

  it("scrubs whatever nests the identifying key, at any depth", () => {
    const scrubbed = scrubForAtlas({ a: { b: { c: { d: { email: SECRETS.email, keep: "ok" } } } } });
    const wire = JSON.stringify(scrubbed);
    expect(wire).not.toContain(SECRETS.email);
    expect(wire).toContain("ok");
  });
});
