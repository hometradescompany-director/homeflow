import { describe, expect, it } from "vitest";

import { HEARTBEAT4_VERSION } from "@/lib/heartbeat4";
import { createLocalTransport, createAtlasBridge } from "@/lib/heartbeat4-bridge.server";
import { createFakeSupabase, opsFor } from "@/test/fake-supabase";

describe("Heartbeat4 local event recording (characterization)", () => {
  it("appends a property event carrying the heartbeat version", async () => {
    const client = createFakeSupabase();
    const bridge = createAtlasBridge(client as never);
    expect(bridge.transport).toBe("local-event-log");

    await bridge.record({
      entityType: "property",
      entityId: "entity",
      propertyId: "property",
      eventName: "property.registered",
      payload: { a: 1 },
    });

    const inserts = opsFor(client, "property_events", "insert");
    expect(inserts).toHaveLength(1);
    const rows = inserts[0]!.payload as Record<string, unknown>[];
    expect(rows[0]).toMatchObject({
      property_id: "property",
      subject_entity_type: "property",
      subject_entity_id: "entity",
      event_name: "property.registered",
      confidence: 1,
    });
    expect((rows[0]!["payload"] as Record<string, unknown>)["heartbeat"]).toBe(HEARTBEAT4_VERSION);
  });

  it("does not touch the database for an empty batch", async () => {
    const client = createFakeSupabase();
    const result = await createLocalTransport(client as never).publish([]);
    expect(result).toEqual({ accepted: 0, status: "local" });
    expect(client.ops).toHaveLength(0);
  });

  it("surfaces a local write failure loudly", async () => {
    const client = createFakeSupabase(() => ({ data: null, error: { message: "nope" } }));
    await expect(
      createAtlasBridge(client as never).record({
        entityType: "property",
        entityId: "e",
        propertyId: "p",
        eventName: "property.registered",
      }),
    ).rejects.toThrow(/local publish failed/);
  });
});