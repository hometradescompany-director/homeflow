import { beforeEach, describe, expect, it, vi } from "vitest";

import { createFakeSupabase, opsFor, type FakeHandler } from "@/test/fake-supabase";

const fake = { client: createFakeSupabase() };

vi.mock("@/integrations/supabase/client.server", () => ({
  get supabaseAdmin() {
    return fake.client;
  },
}));

vi.mock("@/lib/homeflow.server", () => ({
  registerProperty: vi.fn(async () => ({
    propertyId: "11111111-1111-1111-1111-111111111111",
    formattedAddress: "12 Example Street, Suburb",
  })),
  attachClientPhoto: vi.fn(async () => ({ evidenceId: "evidence-1", url: "https://signed.test/photo" })),
  materialSchedule: vi.fn(async () => []),
}));

vi.mock("@/lib/room-intel.server", () => ({
  identifyRoom: vi.fn(async () => ({ elementId: "element-1", roomLabel: "Kitchen", observations: [], pathways: [] })),
  choosePathway: vi.fn(async () => ({ id: "pathway-1", pathway_tier: "refresh" })),
  renderPathway: vi.fn(async () => ({ url: "https://signed.test/render" })),
  derivePathwayScope: vi.fn(async () => ({ pathway: { tierLabel: "Refresh" }, trades: [] })),
}));

const GUEST = "22222222-2222-2222-2222-222222222222";
const PROPERTY = "11111111-1111-1111-1111-111111111111";

function withHandler(handler: FakeHandler) {
  fake.client = createFakeSupabase(handler);
  return fake.client;
}

const guestRow = {
  id: PROPERTY,
  formatted_address: "12 Example Street, Suburb",
  display_name: "12 Example Street",
  share_token: null,
  guest_token: GUEST,
  owner_id: null,
};

describe("guest walkthrough (characterization)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("step one creates a real property and returns a guest token", async () => {
    withHandler(() => ({ data: null, error: null }));
    const { startWalk } = await import("@/lib/demo.server");
    const result = await startWalk("12 Example Street, Suburb");
    expect(result.propertyId).toBe(PROPERTY);
    expect(result.formattedAddress).toBe("12 Example Street, Suburb");
    expect(result.guestToken).toMatch(/^[0-9a-f-]{36}$/);
  });

  it("refuses every write without the token that created the walk", async () => {
    withHandler(() => ({ data: guestRow, error: null }));
    const { requireGuestProperty, attachGuestPhoto, identifyGuestRoom } = await import("@/lib/demo.server");
    await expect(requireGuestProperty("wrong-token", PROPERTY)).rejects.toThrow(/could not be found/);
    await expect(
      attachGuestPhoto("wrong-token", { propertyId: PROPERTY, dataUrl: "x", mediaType: "image/png" }),
    ).rejects.toThrow(/could not be found/);
    await expect(
      identifyGuestRoom("wrong-token", { propertyId: PROPERTY, roomLabel: "Kitchen", roomRole: null }),
    ).rejects.toThrow(/could not be found/);
  });

  it("attaches a photo and identifies the room for the holder of the token", async () => {
    withHandler(() => ({ data: guestRow, error: null }));
    const { attachGuestPhoto, identifyGuestRoom } = await import("@/lib/demo.server");
    await expect(
      attachGuestPhoto(GUEST, { propertyId: PROPERTY, dataUrl: "data:image/png;base64,AA", mediaType: "image/png" }),
    ).resolves.toMatchObject({ evidenceId: "evidence-1" });
    await expect(
      identifyGuestRoom(GUEST, { propertyId: PROPERTY, roomLabel: "Kitchen", roomRole: "Cooking for five" }),
    ).resolves.toMatchObject({ roomLabel: "Kitchen" });
  });

  it("keeps the walk alive when the pathway render fails", async () => {
    withHandler(() => ({ data: guestRow, error: null }));
    const intel = await import("@/lib/room-intel.server");
    vi.mocked(intel.renderPathway).mockRejectedValueOnce(new Error("AI queue is busy"));
    const { chooseGuestPathway } = await import("@/lib/demo.server");
    const result = await chooseGuestPathway(GUEST, { propertyId: PROPERTY, pathwayId: "pathway-1", render: true });
    expect(result.chosen).toMatchObject({ id: "pathway-1" });
    expect(result.render).toMatchObject({ error: "AI queue is busy" });
    expect(result.scope).toMatchObject({ trades: [] });
  });

  it("mints one share token, records the event, and reuses an existing token", async () => {
    const client = withHandler(() => ({ data: guestRow, error: null }));
    const { shareWalk } = await import("@/lib/demo.server");
    const first = await shareWalk(GUEST, PROPERTY);
    expect(first.token).toMatch(/^[0-9a-f]{32}$/);
    const update = opsFor(client, "properties", "update")[0]!;
    expect((update.payload as Record<string, unknown>)["atlas_sync_status"]).toBe("pending");
    expect(opsFor(client, "property_events", "insert")).toHaveLength(1);

    const reuse = withHandler(() => ({ data: { ...guestRow, share_token: "existing" }, error: null }));
    expect(await shareWalk(GUEST, PROPERTY)).toEqual({ token: "existing" });
    expect(opsFor(reuse, "properties", "update")).toHaveLength(0);
  });

  it("claims the walk for a signed-in owner and clears the guest token", async () => {
    const client = withHandler(() => ({ data: { id: PROPERTY }, error: null }));
    const { claimWalk } = await import("@/lib/demo.server");
    const result = await claimWalk("user-1", GUEST, PROPERTY);
    expect(result).toEqual({ claimed: true, propertyId: PROPERTY });
    const update = opsFor(client, "properties", "update")[0]!;
    expect(update.payload).toEqual({ owner_id: "user-1", guest_token: null });
    expect(update.filters.some((f) => f.column === "guest_token" && f.value === GUEST)).toBe(true);
  });

  it("reports a dead share link as nothing to show rather than an error", async () => {
    withHandler((op) => (op.table === "properties" ? { data: null, error: null } : { data: [], error: null }));
    const { loadSharedWalk } = await import("@/lib/demo.server");
    expect(await loadSharedWalk("deadtokendeadtoken")).toBeNull();
  });

  it("exposes only safe fields on a live shared walk", async () => {
    withHandler((op) => {
      if (op.table === "properties")
        return {
          data: {
            id: PROPERTY,
            display_name: "12 Example Street",
            formatted_address: "12 Example Street, Suburb",
            created_at: "2026-01-01T00:00:00.000Z",
          },
          error: null,
        };
      if (op.table === "room_observations")
        return {
          data: [
            {
              id: "obs-1",
              observation_kind: "light",
              statement: "Daylight arrives from one side only",
              basis: "Street view frame",
              confidence: 0.35,
              source_evidence_id: "ev-1",
              twin_element_id: "element-1",
            },
          ],
          error: null,
        };
      if (op.table === "property_evidence")
        return {
          data: [
            {
              id: "ev-1",
              source: "client_upload",
              storage_bucket: "property-evidence",
              storage_path: "p/photo.jpg",
              metadata: {},
              captured_at: null,
              created_at: "2026-01-01T00:00:00.000Z",
              confidence: 0.6,
            },
          ],
          error: null,
        };
      if (op.table === "twin_elements")
        return { data: { id: "element-1", label: "Kitchen", attributes: { room_type: "kitchen" } }, error: null };
      return { data: null, error: null };
    });

    const { loadSharedWalk } = await import("@/lib/demo.server");
    const walk = await loadSharedWalk("livetokenlivetoken");
    expect(Object.keys(walk!.property).sort()).toEqual(["displayName", "formattedAddress", "sharedAt"]);
    expect(walk!.room).toEqual({ label: "Kitchen", roomType: "kitchen" });
    expect(walk!.observations[0]!.sourceUrl).toContain("https://signed.test/");
    expect(JSON.stringify(walk)).not.toContain("guest_token");
    expect(JSON.stringify(walk)).not.toContain("owner_id");
  });
});