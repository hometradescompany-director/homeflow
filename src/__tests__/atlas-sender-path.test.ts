/**
 * Phase 2C — sender verification, stopping short of the network.
 *
 * The whole outbound path is exercised: a local Home Flow action writes its
 * own event, the event is queued, masked, validated and moved to `pending`.
 * `publishEvent` is a double, so no packet is ever sent.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

import { createFakeSupabase, opsFor } from "@/test/fake-supabase";

const atlas = { publishEvent: vi.fn(), enabled: vi.fn(() => true) };

vi.mock("@/lib/atlas/client.server", () => ({
  publishEvent: (...args: unknown[]) => atlas.publishEvent(...args),
  atlasSyncEnabled: () => atlas.enabled(),
  atlasConfig: () => ({ baseUrl: "https://atlas.test", token: "t", clientId: "homeflow" }),
}));

const PROPERTY = "11111111-1111-1111-1111-111111111111";
const ELEMENT = "22222222-2222-2222-2222-222222222222";
const EVENT = "33333333-3333-4333-8333-333333333333";

const record = {
  entityType: "room_observation",
  entityId: ELEMENT,
  propertyId: PROPERTY,
  parentId: ELEMENT,
  eventName: "room.observation_recorded",
  payload: { statement: "Daylight arrives from one side only", formatted_address: "12 Example Street" },
  confidence: 0.6,
};

const queued = {
  id: "row-1",
  event_id: EVENT,
  property_id: PROPERTY,
  subject_entity_type: "room_observation",
  subject_entity_id: ELEMENT,
  event_name: "room.observation_recorded",
  occurred_at: "2026-01-01T00:00:00.000Z",
  payload: { statement: "Daylight arrives from one side only", confidence: 0.6, parent_entity_id: ELEMENT },
  source_sequence: 7,
  attempts: 0,
};

function withQueue(row: Record<string, unknown> = queued) {
  return createFakeSupabase((op) =>
    op.table === "atlas_outbox" && op.op === "select" ? { data: [row], error: null } : { data: null, error: null },
  );
}

describe("Atlas sender path", () => {
  beforeEach(() => {
    atlas.publishEvent.mockReset();
    atlas.enabled.mockReturnValue(true);
  });

  it("writes the local event before it queues anything, and lands in pending", async () => {
    const client = createFakeSupabase((op) =>
      op.table === "property_events" && op.op === "insert"
        ? { data: [{ id: EVENT, occurred_at: queued.occurred_at }], error: null }
        : { data: null, error: null },
    );
    const { createAtlasTransport } = await import("@/lib/heartbeat4-bridge.server");
    const result = await createAtlasTransport(client as never).publish([record]);

    // Local first: the event log write precedes the queue write.
    const order = client.ops.filter((op) => op.op === "insert").map((op) => op.table);
    expect(order).toEqual(["property_events", "atlas_outbox"]);
    expect(result).toEqual({ accepted: 1, status: "pending" });

    const rows = opsFor(client, "atlas_outbox", "insert")[0]!.payload as Record<string, unknown>[];
    expect(rows[0]).toMatchObject({
      event_id: EVENT,
      status: "pending",
      contract_version: "atlas-event/v1",
      subject_entity_type: "room_observation",
    });
    // Nothing has been sent.
    expect(atlas.publishEvent).not.toHaveBeenCalled();
  });

  it("keeps working with sync off: local event, no queue, no Atlas identity needed", async () => {
    atlas.enabled.mockReturnValue(false);
    const client = createFakeSupabase(() => ({ data: [{ id: EVENT, occurred_at: queued.occurred_at }], error: null }));
    const { createAtlasBridge } = await import("@/lib/heartbeat4-bridge.server");
    const bridge = createAtlasBridge(client as never);
    expect(bridge.transport).toBe("local-event-log");
    await bridge.record(record);
    expect(opsFor(client, "property_events", "insert")).toHaveLength(1);
    expect(opsFor(client, "atlas_outbox")).toHaveLength(0);
  });

  it("still records the local event when queueing fails", async () => {
    const client = createFakeSupabase((op) => {
      if (op.table === "property_events") return { data: [{ id: EVENT, occurred_at: queued.occurred_at }], error: null };
      return { data: null, error: { message: "queue unavailable" } };
    });
    const { createAtlasTransport } = await import("@/lib/heartbeat4-bridge.server");
    await expect(createAtlasTransport(client as never).publish([record])).resolves.toEqual({
      accepted: 1,
      status: "local",
    });
    expect(opsFor(client, "property_events", "insert")).toHaveLength(1);
  });

  it("pending → synced on acceptance, and only delivery metadata is touched", async () => {
    atlas.publishEvent.mockResolvedValue({ ok: true, data: { event_id: EVENT, accepted: true, duplicate: false } });
    const client = withQueue();
    const { drainOutbox } = await import("@/lib/atlas/outbox.server");
    expect(await drainOutbox(client as never)).toMatchObject({ attempted: 1, synced: 1, failed: 0 });

    const update = opsFor(client, "atlas_outbox", "update")[0]!.payload as Record<string, unknown>;
    expect(Object.keys(update).sort()).toEqual(["attempts", "last_error", "status"]);
    expect(update["status"]).toBe("synced");
    // The queued body is never rewritten, so a retry cannot send something else.
    expect(update).not.toHaveProperty("payload");
    expect(update).not.toHaveProperty("event_id");
  });

  it("only drains pending rows, so diverged and failed wait for a person", async () => {
    atlas.publishEvent.mockResolvedValue({ ok: true, data: { event_id: EVENT, accepted: true, duplicate: false } });
    const client = withQueue();
    const { drainOutbox } = await import("@/lib/atlas/outbox.server");
    await drainOutbox(client as never);
    const select = opsFor(client, "atlas_outbox", "select")[0]!;
    expect(select.filters).toEqual(
      expect.arrayContaining([{ kind: "eq", column: "status", value: "pending" }]),
    );
  });

  it("replays under the same event id, so a retry cannot duplicate the canonical event", async () => {
    atlas.publishEvent.mockResolvedValue({ ok: false, retryable: true, status: 503, error: "Atlas 503" });
    const { drainOutbox } = await import("@/lib/atlas/outbox.server");
    await drainOutbox(withQueue() as never);
    await drainOutbox(withQueue({ ...queued, attempts: 1 }) as never);
    const [first, second] = atlas.publishEvent.mock.calls.map(
      (call) => call[0] as { event_id: string; subject_ref: string },
    );
    expect(first!.event_id).toBe(EVENT);
    expect(second!.event_id).toBe(EVENT);
    expect(second!.subject_ref).toBe(first!.subject_ref);
  });

  it("defers up to six attempts, then fails without touching the local event", async () => {
    atlas.publishEvent.mockResolvedValue({ ok: false, retryable: true, status: 503, error: "Atlas 503" });
    const { drainOutbox } = await import("@/lib/atlas/outbox.server");

    for (const attempts of [0, 1, 2, 3, 4]) {
      const client = withQueue({ ...queued, attempts });
      expect(await drainOutbox(client as never), `attempt ${attempts + 1}`).toMatchObject({ deferred: 1, failed: 0 });
    }

    const sixth = withQueue({ ...queued, attempts: 5 });
    expect(await drainOutbox(sixth as never)).toMatchObject({ failed: 1, deferred: 0 });
    const update = opsFor(sixth, "atlas_outbox", "update")[0]!.payload as Record<string, unknown>;
    expect(update).toMatchObject({ status: "failed", attempts: 6 });
    // Six failures are a delivery problem, not a memory problem.
    expect(opsFor(sixth, "property_events")).toHaveLength(0);
  });

  it("refuses to send a row that cannot be represented safely, and never marks it synced", async () => {
    atlas.publishEvent.mockResolvedValue({ ok: true, data: { event_id: EVENT, accepted: true, duplicate: false } });
    const leaky = { ...queued, payload: { ...queued.payload, contact: "jarrod@hometradesco.com" } };
    const client = withQueue(leaky);
    const { drainOutbox } = await import("@/lib/atlas/outbox.server");
    const result = await drainOutbox(client as never);

    expect(result).toMatchObject({ attempted: 1, synced: 0, rejected: 1, failed: 1 });
    expect(atlas.publishEvent).not.toHaveBeenCalled();
    const update = opsFor(client, "atlas_outbox", "update")[0]!.payload as Record<string, unknown>;
    expect(update["status"]).toBe("failed");
    expect(String(update["last_error"])).toContain("contract validation");
  });
});
