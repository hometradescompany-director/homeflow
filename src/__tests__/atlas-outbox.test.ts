import { beforeEach, describe, expect, it, vi } from "vitest";

import { createFakeSupabase, opsFor } from "@/test/fake-supabase";

const atlas = { publishEvent: vi.fn() };

vi.mock("@/lib/atlas/client.server", () => ({
  publishEvent: (...args: unknown[]) => atlas.publishEvent(...args),
  atlasSyncEnabled: () => true,
  atlasConfig: () => ({ baseUrl: "https://atlas.test", token: "t", clientId: "homeflow" }),
}));

const PROPERTY = "11111111-1111-1111-1111-111111111111";
const ELEMENT = "22222222-2222-2222-2222-222222222222";

const queued = {
  id: "row-1",
  event_id: "33333333-3333-4333-8333-333333333333",
  property_id: PROPERTY,
  subject_entity_type: "room_observation",
  subject_entity_id: ELEMENT,
  event_name: "room.observation_recorded",
  occurred_at: "2026-01-01T00:00:00.000Z",
  payload: {
    statement: "Daylight arrives from one side only",
    formatted_address: "12 Example Street",
    source_evidence_id: ELEMENT,
    parent_entity_id: ELEMENT,
    confidence: 0.6,
  },
  source_sequence: 7,
  attempts: 0,
};

describe("Atlas outbox", () => {
  beforeEach(() => atlas.publishEvent.mockReset());

  it("queues an event keyed by the local event id", async () => {
    const client = createFakeSupabase();
    const { enqueue } = await import("@/lib/atlas/outbox.server");
    await enqueue(client as never, [
      {
        eventId: queued.event_id,
        propertyId: PROPERTY,
        subjectEntityType: "room_observation",
        subjectEntityId: ELEMENT,
        eventName: "room.observation_recorded",
        payload: { statement: "x" },
        occurredAt: queued.occurred_at,
        confidence: 0.6,
      },
    ]);
    const rows = opsFor(client, "atlas_outbox", "insert")[0]!.payload as Record<string, unknown>[];
    expect(rows[0]).toMatchObject({ event_id: queued.event_id, status: "pending" });
  });

  it("treats an already-queued event as success, not an error", async () => {
    const client = createFakeSupabase(() => ({ data: null, error: { message: "duplicate key value" } }));
    const { enqueue } = await import("@/lib/atlas/outbox.server");
    await expect(
      enqueue(client as never, [
        {
          eventId: queued.event_id,
          propertyId: PROPERTY,
          subjectEntityType: "property",
          subjectEntityId: PROPERTY,
          eventName: "property.shared",
          payload: {},
          occurredAt: queued.occurred_at,
          confidence: 1,
        },
      ]),
    ).resolves.toEqual({ queued: 1 });
  });

  it("maps a queued row onto the event contract with nothing identifying", async () => {
    const { toAtlasEvent } = await import("@/lib/atlas/outbox.server");
    const event = toAtlasEvent(queued);
    // Atlas's envelope: the local event id is the de-duplication key.
    expect(event.contract).toBe("atlas-event/v1");
    expect(event.event_id).toBe(queued.event_id);
    expect(event.name).toBe("room.observation_recorded");
    expect(event.source_sequence).toBe(7);
    expect(event.subject_ref).toMatch(/^hf_room_observation_/);
    // Home Flow's own semantics live in the payload, where the contract allows them.
    expect(event.payload["confidence"]).toBe(0.6);
    expect(event.payload["subject_entity_type"]).toBe("room_observation");
    expect(event.payload["parent_ref"]).toMatch(/^hf_twin_element_/);
    expect(JSON.stringify(event.payload)).not.toContain("Example Street");
    expect(JSON.stringify(event)).not.toContain(ELEMENT);
    expect(event.payload["statement"]).toBe("Daylight arrives from one side only");
  });

  it("keeps a property parent a property, and an element parent an element", async () => {
    const { toAtlasEvent } = await import("@/lib/atlas/outbox.server");

    const propertyParent = toAtlasEvent({
      ...queued,
      subject_entity_type: "twin_element",
      subject_entity_id: ELEMENT,
      payload: { ...queued.payload, parent_entity_id: PROPERTY, parent_entity_type: "property" },
    });
    expect(propertyParent.payload["parent_ref"]).toMatch(/^hf_property_/);

    const elementParent = toAtlasEvent({
      ...queued,
      payload: { ...queued.payload, parent_entity_id: ELEMENT, parent_entity_type: "twin_element" },
    });
    expect(elementParent.payload["parent_ref"]).toMatch(/^hf_twin_element_/);

    // No stored kind: the property id proves a property parent, anything else is an element.
    const legacyProperty = toAtlasEvent({ ...queued, payload: { parent_entity_id: PROPERTY } });
    expect(legacyProperty.payload["parent_ref"]).toMatch(/^hf_property_/);
    const legacyElement = toAtlasEvent({ ...queued, payload: { parent_entity_id: ELEMENT } });
    expect(legacyElement.payload["parent_ref"]).toMatch(/^hf_twin_element_/);

    // No parent at all stays absent rather than becoming a masked subject.
    expect(toAtlasEvent({ ...queued, payload: {} }).payload["parent_ref"]).toBeNull();
  });

  it("queues the parent kind it was given", async () => {
    const client = createFakeSupabase();
    const { enqueue } = await import("@/lib/atlas/outbox.server");
    await enqueue(client as never, [
      {
        eventId: queued.event_id,
        propertyId: PROPERTY,
        subjectEntityType: "twin_element",
        subjectEntityId: ELEMENT,
        parentEntityType: "property",
        parentEntityId: PROPERTY,
        eventName: "room.identified",
        payload: {},
        occurredAt: queued.occurred_at,
        confidence: 0.6,
      },
    ]);
    const rows = opsFor(client, "atlas_outbox", "insert")[0]!.payload as Record<string, unknown>[];
    expect(rows[0]!["payload"]).toMatchObject({ parent_entity_id: PROPERTY, parent_entity_type: "property" });
  });

  it("sends one event per POST and marks it synced, duplicates included", async () => {
    // Atlas de-duplicates on the event id, so a duplicate is a delivered event.
    atlas.publishEvent.mockResolvedValue({
      ok: true,
      data: { contract: "atlas-event/v1", event_id: queued.event_id, atlas_event_id: "a-1", accepted: true, duplicate: true },
    });
    const client = createFakeSupabase((op) =>
      op.table === "atlas_outbox" && op.op === "select" ? { data: [queued], error: null } : { data: null, error: null },
    );
    const { drainOutbox } = await import("@/lib/atlas/outbox.server");
    const result = await drainOutbox(client as never);
    expect(result).toMatchObject({ attempted: 1, synced: 1, failed: 0 });
    expect(atlas.publishEvent).toHaveBeenCalledTimes(1);
    expect(atlas.publishEvent.mock.calls[0]![0]).not.toHaveProperty("events");
    expect(opsFor(client, "atlas_outbox", "update")[0]!.payload).toMatchObject({ status: "synced" });
  });

  it("defers a retryable failure with backoff and gives up on a permanent one", async () => {
    const client = () =>
      createFakeSupabase((op) =>
        op.table === "atlas_outbox" && op.op === "select"
          ? { data: [queued], error: null }
          : { data: null, error: null },
      );
    const { drainOutbox, nextAttemptAt } = await import("@/lib/atlas/outbox.server");

    atlas.publishEvent.mockResolvedValue({ ok: false, retryable: true, status: 503, error: "Atlas 503" });
    const soft = client();
    expect(await drainOutbox(soft as never)).toMatchObject({ deferred: 1, failed: 0 });
    const deferredUpdate = opsFor(soft, "atlas_outbox", "update")[0]!.payload as Record<string, unknown>;
    expect(deferredUpdate["status"]).toBe("pending");
    expect(deferredUpdate["attempts"]).toBe(1);
    expect(typeof deferredUpdate["next_attempt_at"]).toBe("string");

    atlas.publishEvent.mockResolvedValue({ ok: false, retryable: false, status: 422, error: "Atlas 422" });
    const hard = client();
    expect(await drainOutbox(hard as never)).toMatchObject({ failed: 1, deferred: 0 });
    expect(opsFor(hard, "atlas_outbox", "update")[0]!.payload).toMatchObject({ status: "failed" });

    // Backoff grows and is capped so an outage cannot become a hot loop.
    const now = new Date("2026-01-01T00:00:00.000Z");
    expect(nextAttemptAt(1, now)).toBe("2026-01-01T00:00:30.000Z");
    expect(nextAttemptAt(3, now)).toBe("2026-01-01T00:02:00.000Z");
    expect(nextAttemptAt(50, now)).toBe("2026-01-01T01:00:00.000Z");
  });

  it("does nothing when nothing is due", async () => {
    const client = createFakeSupabase(() => ({ data: [], error: null }));
    const { drainOutbox } = await import("@/lib/atlas/outbox.server");
    expect(await drainOutbox(client as never)).toEqual({ attempted: 0, synced: 0, failed: 0, deferred: 0 });
    expect(atlas.publishEvent).not.toHaveBeenCalled();
  });
});