import { beforeEach, describe, expect, it, vi } from "vitest";

import { createFakeSupabase, opsFor } from "@/test/fake-supabase";

const atlas = { registerEntity: vi.fn(), enabled: vi.fn(() => true) };

vi.mock("@/lib/atlas/client.server", () => ({
  registerEntity: (...args: unknown[]) => atlas.registerEntity(...args),
  atlasSyncEnabled: () => atlas.enabled(),
}));

const PROPERTY = "11111111-1111-1111-1111-111111111111";

const input = {
  entityType: "property",
  entityId: PROPERTY,
  attributes: { formatted_address: "12 Example Street", room_count: 4 },
  confidence: 0.6,
};

describe("Atlas entity registration", () => {
  beforeEach(() => {
    atlas.registerEntity.mockReset();
    atlas.enabled.mockReturnValue(true);
  });

  it("registers once and stores the returned Atlas identity", async () => {
    atlas.registerEntity.mockResolvedValue({ ok: true, data: { atlas_entity_id: "atlas-1" } });
    const client = createFakeSupabase((op) =>
      op.table === "atlas_entity_map" && op.op === "insert"
        ? { data: { id: "map-1", external_id: "hf_property_x", atlas_entity_id: null, sync_status: "pending", attempts: 0 }, error: null }
        : { data: null, error: null },
    );
    const { ensureAtlasEntity } = await import("@/lib/atlas/registry.server");
    const result = await ensureAtlasEntity(client as never, input);
    expect(result).toMatchObject({ atlasEntityId: "atlas-1", status: "synced" });
    expect(opsFor(client, "atlas_entity_map", "update")[0]!.payload).toMatchObject({
      atlas_entity_id: "atlas-1",
      sync_status: "synced",
    });
  });

  it("never sends the address, and never registers twice", async () => {
    atlas.registerEntity.mockResolvedValue({ ok: true, data: { atlas_entity_id: "atlas-1" } });
    const fresh = createFakeSupabase((op) =>
      op.table === "atlas_entity_map" && op.op === "insert"
        ? { data: { id: "map-1", external_id: "hf_property_x", atlas_entity_id: null, sync_status: "pending", attempts: 0 }, error: null }
        : { data: null, error: null },
    );
    const { ensureAtlasEntity } = await import("@/lib/atlas/registry.server");
    await ensureAtlasEntity(fresh as never, input);
    const sent = JSON.stringify(atlas.registerEntity.mock.calls[0]![0]);
    expect(sent).not.toContain("Example Street");
    expect(sent).not.toContain(PROPERTY);
    expect(atlas.registerEntity.mock.calls[0]![0].metadata.room_count).toBe(4);

    atlas.registerEntity.mockClear();
    const known = createFakeSupabase(() => ({
      data: { id: "map-1", external_id: "hf_property_x", atlas_entity_id: "atlas-1", sync_status: "synced", attempts: 1 },
      error: null,
    }));
    expect(await ensureAtlasEntity(known as never, input)).toMatchObject({
      atlasEntityId: "atlas-1",
      status: "synced",
    });
    expect(atlas.registerEntity).not.toHaveBeenCalled();
  });

  it("stays local when Atlas sync is switched off", async () => {
    atlas.enabled.mockReturnValue(false);
    const client = createFakeSupabase((op) =>
      op.op === "insert"
        ? { data: { id: "map-1", external_id: "hf_property_x", atlas_entity_id: null, sync_status: "local", attempts: 0 }, error: null }
        : { data: null, error: null },
    );
    const { ensureAtlasEntity } = await import("@/lib/atlas/registry.server");
    expect(await ensureAtlasEntity(client as never, input)).toMatchObject({ atlasEntityId: null, status: "local" });
    expect(atlas.registerEntity).not.toHaveBeenCalled();
  });

  it("separates a retryable outage from a permanent rejection", async () => {
    const build = () =>
      createFakeSupabase((op) =>
        op.table === "atlas_entity_map" && op.op === "insert"
          ? { data: { id: "map-1", external_id: "hf_property_x", atlas_entity_id: null, sync_status: "pending", attempts: 0 }, error: null }
          : { data: null, error: null },
      );
    const { ensureAtlasEntity } = await import("@/lib/atlas/registry.server");

    atlas.registerEntity.mockResolvedValue({ ok: false, retryable: true, status: 503, error: "Atlas 503" });
    expect(await ensureAtlasEntity(build() as never, input)).toMatchObject({ status: "pending" });

    atlas.registerEntity.mockResolvedValue({ ok: false, retryable: false, status: 400, error: "Atlas 400" });
    expect(await ensureAtlasEntity(build() as never, input)).toMatchObject({ status: "failed" });
  });

  it("marks a conflict as diverged rather than synced", async () => {
    // Atlas refuses a conflicting identity with 409; only a person resolves it.
    atlas.registerEntity.mockResolvedValue({
      ok: false,
      retryable: false,
      status: 409,
      error: "Atlas 409: external identity already mapped to a different kind",
    });
    const client = createFakeSupabase((op) =>
      op.table === "atlas_entity_map" && op.op === "insert"
        ? { data: { id: "map-1", external_id: "hf_property_x", atlas_entity_id: null, sync_status: "pending", attempts: 0 }, error: null }
        : { data: null, error: null },
    );
    const { ensureAtlasEntity } = await import("@/lib/atlas/registry.server");
    expect(await ensureAtlasEntity(client as never, input)).toMatchObject({ status: "diverged" });
  });
});