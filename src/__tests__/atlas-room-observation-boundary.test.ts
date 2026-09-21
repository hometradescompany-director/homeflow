/**
 * Contract boundary: `room_observation`.
 *
 * Atlas publishes no entity kind for an observation, so Home Flow must always
 * emit one as an *event*, carrying its own semantics inside `payload`: the
 * subject kind, the parent reference, and Home Flow's own confidence. This
 * pins that behaviour, and pins that nothing identifying ever serialises.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const HMAC_SECRET = "test-subject-secret-value";
const PROPERTY_ID = "8c9d1f3a-1111-4222-8333-444455556666";
const ELEMENT_ID = "1a2b3c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d";
const OBSERVATION_ID = "9f8e7d6c-5b4a-4392-8271-605f4e3d2c1b";
const EVENT_ID = "6f1f2d5a-3b7c-4e88-9a1a-2f0c5d7e91aa";

function queuedRow(payload: Record<string, unknown>) {
  return {
    id: "row-1",
    event_id: EVENT_ID,
    property_id: PROPERTY_ID,
    subject_entity_type: "room_observation",
    subject_entity_id: OBSERVATION_ID,
    event_name: "home_flow.observation_recorded",
    occurred_at: "2026-08-28T02:00:00.000Z",
    payload,
    source_sequence: 3,
    attempts: 0,
  };
}

describe("room_observation crosses the boundary as an event", () => {
  beforeEach(() => {
    vi.resetModules();
    process.env["HOMEFLOW_SUBJECT_HMAC_SECRET"] = HMAC_SECRET;
    process.env["ATLAS_SYNC_ENABLED"] = "false";
  });

  it("carries subject kind, parent reference and local confidence in the payload", async () => {
    const { toAtlasEvent } = await import("@/lib/atlas/outbox.server");
    const event = toAtlasEvent(
      queuedRow({
        observation_kind: "natural_light",
        statement: "The room reads dim through the afternoon.",
        basis: "Single street view frame.",
        parent_entity_id: ELEMENT_ID,
        parent_entity_type: "twin_element",
        confidence: 0.6,
      }) as never,
    );

    expect(event.contract).toBe("atlas-event/v1");
    expect(event.name).toBe("home_flow.observation_recorded");
    expect(event.subject_ref).toMatch(/^hf_room_observation_[0-9a-f]{32}$/);
    expect(event.payload["subject_entity_type"]).toBe("room_observation");
    expect(event.payload["parent_ref"]).toMatch(/^hf_twin_element_[0-9a-f]{32}$/);
    expect(event.payload["confidence"]).toBe(0.6);
    // Home Flow's confidence stays Home Flow's: it is never on the envelope.
    expect(Object.keys(event)).not.toContain("confidence");
    expect(Object.keys(event)).not.toContain("subject_entity_type");
  });

  it("keeps observation evidence separate from consent, authority and execution", async () => {
    const { toAtlasEvent } = await import("@/lib/atlas/outbox.server");
    const event = toAtlasEvent(
      queuedRow({
        observation_kind: "natural_light",
        statement: "The room reads dim through the afternoon.",
        basis: "Single street view frame.",
        parent_entity_id: ELEMENT_ID,
        parent_entity_type: "twin_element",
        confidence: 0.6,
      }) as never,
    );

    expect(event.name).toBe("home_flow.observation_recorded");

    // An observation is evidence about the world, not an instruction from a
    // principal. The Atlas-bound envelope must never silently acquire fields
    // that could be interpreted as present-tense permission or execution.
    for (const forbidden of [
      "authority",
      "authorization",
      "authorisation",
      "consent",
      "permission",
      "intent",
      "execute",
      "command",
      "approved",
    ]) {
      expect(Object.keys(event)).not.toContain(forbidden);
      expect(Object.keys(event.payload)).not.toContain(forbidden);
    }
  });

  it("never serialises a raw id, address, contact detail or photo path", async () => {
    const { toAtlasEvent } = await import("@/lib/atlas/outbox.server");
    const { validateOutboundEvent } = await import("@/lib/atlas/validate.server");
    const event = toAtlasEvent(
      queuedRow({
        observation_kind: "natural_light",
        statement: "Afternoon light is blocked by the neighbouring carport.",
        basis: "Client upload.",
        parent_entity_id: ELEMENT_ID,
        parent_entity_type: "twin_element",
        confidence: 0.6,
      }) as never,
    );

    const wire = JSON.stringify(event);
    for (const leak of [PROPERTY_ID, ELEMENT_ID, OBSERVATION_ID, "Grevillea", "@example.com"]) {
      expect(wire).not.toContain(leak);
    }
    expect(validateOutboundEvent(event)).toEqual({ ok: true });
  });

  it("refuses to send when a forbidden field is nested in the payload", async () => {
    const { toAtlasEvent } = await import("@/lib/atlas/outbox.server");
    const { validateOutboundEvent } = await import("@/lib/atlas/validate.server");
    const event = toAtlasEvent(
      queuedRow({
        observation_kind: "natural_light",
        statement: "Reads dim.",
        basis: "Frame.",
        parent_entity_id: ELEMENT_ID,
        parent_entity_type: "twin_element",
        confidence: 0.6,
      }) as never,
    );
    // Something later, careless, adds identity deeper in the body.
    (event.payload as Record<string, unknown>)["context"] = { email: "operator@example.test" };
    const result = validateOutboundEvent(event);
    expect(result.ok).toBe(false);
  });

  it("preserves a property parent as property, not as an element", async () => {
    const { toAtlasEvent } = await import("@/lib/atlas/outbox.server");
    const element = toAtlasEvent(
      queuedRow({ parent_entity_id: ELEMENT_ID, parent_entity_type: "twin_element", confidence: 0.6 }) as never,
    );
    const property = toAtlasEvent(
      queuedRow({ parent_entity_id: PROPERTY_ID, parent_entity_type: "property", confidence: 0.6 }) as never,
    );
    expect(element.payload["parent_ref"]).toMatch(/^hf_twin_element_/);
    expect(property.payload["parent_ref"]).toMatch(/^hf_property_/);
  });
});
