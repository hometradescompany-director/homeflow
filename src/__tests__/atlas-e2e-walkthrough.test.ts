/**
 * End to end across the whole outbound pipeline.
 *
 * A walkthrough's observations travel: bridge record → local event log →
 * outbox row → masked Atlas envelope. The recorder captures exactly what would
 * be sent, and the assertions here pin the `room_observation` event shape and
 * prove the identifying material a real walkthrough carries never serialises.
 * `publishEvent` is a double: no packet leaves.
 */
import { beforeEach, afterEach, describe, expect, it, vi } from "vitest";

import { createFakeSupabase, opsFor } from "@/test/fake-supabase";

const atlas = { publishEvent: vi.fn(), enabled: vi.fn(() => true) };

vi.mock("@/lib/atlas/client.server", () => ({
  publishEvent: (...args: unknown[]) => atlas.publishEvent(...args),
  registerEntity: vi.fn(async () => ({ ok: true, atlasEntityId: "atlas-1", status: 200 })),
  atlasSyncEnabled: () => atlas.enabled(),
  atlasConfig: () => ({ baseUrl: "https://atlas.test", token: "t", clientId: "homeflow" }),
}));

const PROPERTY = "44444444-4444-4444-4444-444444444444";
const ELEMENT = "55555555-5555-4555-8555-555555555555";
const OBSERVATION = "66666666-6666-4666-8666-666666666666";
const EVENT = "77777777-7777-4777-8777-777777777777";

/** What a real walkthrough holds locally: address, photo path, contact, notes. */
const localPayload = {
  observation_kind: "natural_light",
  statement: "Daylight arrives from one side only.",
  basis: "Two client-supplied frames.",
  parent_entity_id: ELEMENT,
  parent_entity_type: "twin_element",
  confidence: 0.62,
  source_evidence_id: "88888888-8888-4888-8888-888888888888",
  formatted_address: "12 Example Street, Christchurch",
  latitude: -43.53,
  longitude: 172.62,
  storage_path: "property-uploads/44444444/front.jpg",
  email: "owner@example.com",
  phone: "+64 21 555 0100",
  notes: "Owner is Jane Doe, prefers mornings.",
};

function queueRow(payload: Record<string, unknown>) {
  return {
    id: "row-e2e",
    event_id: EVENT,
    property_id: PROPERTY,
    subject_entity_type: "room_observation",
    subject_entity_id: OBSERVATION,
    event_name: "home_flow.observation_recorded",
    occurred_at: "2026-08-28T02:00:00.000Z",
    payload,
    source_sequence: 11,
    attempts: 0,
  };
}

describe("walkthrough end to end", () => {
  beforeEach(async () => {
    vi.resetModules();
    process.env["HOMEFLOW_SUBJECT_HMAC_SECRET"] = "e2e-subject-secret";
    process.env["ATLAS_SYNC_ENABLED"] = "false";
    atlas.publishEvent.mockReset();
    atlas.publishEvent.mockResolvedValue({ ok: true, status: 202 });
    atlas.enabled.mockReturnValue(true);
    const recorder = await import("@/lib/atlas/recorder.server");
    recorder.clearRecordings();
    recorder.startRecording();
  });

  afterEach(async () => {
    const recorder = await import("@/lib/atlas/recorder.server");
    recorder.stopRecording();
    recorder.clearRecordings();
  });

  it("emits room_observation as an event with the expected payload fields", async () => {
    const { enqueue, drainOutbox } = await import("@/lib/atlas/outbox.server");
    const recorder = await import("@/lib/atlas/recorder.server");

    const client = createFakeSupabase((op) =>
      op.table === "atlas_outbox" && op.op === "select"
        ? { data: [queueRow(localPayload)], error: null }
        : { data: null, error: null },
    );

    const queued = await enqueue(client as never, [
      {
        eventId: EVENT,
        propertyId: PROPERTY,
        subjectEntityType: "room_observation",
        subjectEntityId: OBSERVATION,
        eventName: "home_flow.observation_recorded",
        occurredAt: "2026-08-28T02:00:00.000Z",
        parentEntityId: ELEMENT,
        parentEntityType: "twin_element",
        confidence: 0.62,
        payload: localPayload,
      },
    ]);
    expect(queued.queued).toBe(1);

    // The queued row keeps the local truth; masking happens on the way out.
    const inserted = opsFor(client, "atlas_outbox").find((op) => op.op === "insert");
    expect(inserted).toBeTruthy();

    const summary = await drainOutbox(client as never);
    expect(summary.synced).toBe(1);

    const events = recorder.recordings("event");
    expect(events).toHaveLength(1);
    const request = events[0]!.request as {
      contract: string;
      name: string;
      subject_ref: string;
      atlas_entity_id: unknown;
      payload: Record<string, unknown>;
    };

    expect(request.contract).toBe("atlas-event/v1");
    expect(request.name).toBe("home_flow.observation_recorded");
    expect(request.subject_ref).toMatch(/^hf_room_observation_[0-9a-f]{32}$/);
    expect(request.payload["subject_entity_type"]).toBe("room_observation");
    expect(request.payload["parent_ref"]).toMatch(/^hf_twin_element_[0-9a-f]{32}$/);
    expect(request.payload["parent_entity_type"]).toBe("twin_element");
    expect(request.payload["confidence"]).toBe(0.62);
    expect(request.payload["observation_kind"]).toBe("natural_light");
  });

  it("filters every identifying field across the whole pipeline", async () => {
    const { drainOutbox } = await import("@/lib/atlas/outbox.server");
    const recorder = await import("@/lib/atlas/recorder.server");

    const client = createFakeSupabase((op) =>
      op.table === "atlas_outbox" && op.op === "select"
        ? { data: [queueRow(localPayload)], error: null }
        : { data: null, error: null },
    );
    await drainOutbox(client as never);

    const serialised = JSON.stringify(recorder.recordings("event"));
    for (const leak of [
      "Example Street",
      "-43.53",
      "172.62",
      "property-uploads",
      "owner@example.com",
      "555 0100",
      "Jane Doe",
      PROPERTY,
      ELEMENT,
      OBSERVATION,
    ]) {
      expect(serialised).not.toContain(leak);
    }
    for (const key of ["formatted_address", "latitude", "longitude", "storage_path", "email", "phone", "notes"]) {
      expect(serialised).not.toContain(`"${key}"`);
    }
  });

  it("matches the committed wire shapes with no drift", async () => {
    const { drainOutbox } = await import("@/lib/atlas/outbox.server");
    const recorder = await import("@/lib/atlas/recorder.server");
    const snapshot = (await import("../../docs/atlas/wire-shapes.json")).default as Record<
      string,
      Record<string, string>
    >;

    const client = createFakeSupabase((op) =>
      op.table === "atlas_outbox" && op.op === "select"
        ? { data: [queueRow(localPayload)], error: null }
        : { data: null, error: null },
    );
    await drainOutbox(client as never);

    expect(recorder.diffAgainstShapes(snapshot)).toEqual([]);
  });
});
