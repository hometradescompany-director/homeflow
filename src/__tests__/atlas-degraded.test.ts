/**
 * Phase 2C — degraded behaviour.
 *
 * Atlas being fresh, stale, silent, partial or speaking a different contract
 * are five different situations. None of them may end with Home Flow making
 * guidance up, and none may end with a canonical identity being overwritten.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

import { createFakeSupabase, opsFor } from "@/test/fake-supabase";

const atlas = { ask: vi.fn(), register: vi.fn(), enabled: vi.fn(() => true) };

vi.mock("@/lib/atlas/client.server", () => ({
  askKnowledge: (...args: unknown[]) => atlas.ask(...args),
  registerEntity: (...args: unknown[]) => atlas.register(...args),
  atlasSyncEnabled: () => atlas.enabled(),
}));

/** An Atlas item, already in Home Flow's presentation view (what the cache holds). */
const guidance = [
  {
    id: "g-1",
    principle: "feng_shui.classical — kitchen",
    guidance: "Keep the entry path clear.",
    display_confidence: "observed",
    review_state: "approved",
  },
];

function cacheRow(staleAfter: string, version = "12") {
  return {
    payload: { items: guidance, unavailable: [], notes: "", generated_at: null },
    knowledge_version: version,
    stale_after: staleAfter,
    fetched_at: "2026-01-01T00:00:00.000Z",
  };
}

function clientWithCache(row: unknown | null) {
  return createFakeSupabase((op) =>
    op.table === "atlas_knowledge_cache" && op.op === "select"
      ? { data: row ? [row] : [], error: null }
      : { data: null, error: null },
  );
}

const fresh = () => cacheRow(new Date(Date.now() + 3600_000).toISOString());
const stale = () => cacheRow(new Date(Date.now() - 3600_000).toISOString());

describe("Atlas degraded knowledge", () => {
  beforeEach(() => {
    atlas.ask.mockReset();
    atlas.register.mockReset();
    atlas.enabled.mockReturnValue(true);
  });

  it("fresh cache with Atlas unavailable: answers from cache and does not ask", async () => {
    atlas.ask.mockResolvedValue({ ok: false, retryable: true, status: null, error: "unreachable" });
    const { fetchKnowledge } = await import("@/lib/atlas/knowledge.server");
    const answer = await fetchKnowledge(clientWithCache(fresh()) as never, "feng_shui", { spatial_entity: "kitchen" });
    expect(answer).toMatchObject({ freshness: "cache", guidance });
    expect(atlas.ask).not.toHaveBeenCalled();
  });

  it("stale cache with Atlas unavailable: answers from the last known copy, labelled stale", async () => {
    atlas.ask.mockResolvedValue({ ok: false, retryable: true, status: null, error: "unreachable" });
    const { fetchKnowledge } = await import("@/lib/atlas/knowledge.server");
    const answer = await fetchKnowledge(clientWithCache(stale()) as never, "feng_shui", { spatial_entity: "kitchen" });
    expect(answer).toMatchObject({ freshness: "stale_cache", knowledgeVersion: "12", guidance });
  });

  it("no cache with Atlas unavailable: shows nothing rather than something invented", async () => {
    atlas.ask.mockResolvedValue({ ok: false, retryable: true, status: null, error: "unreachable" });
    const { fetchKnowledge, guidancePromptLines } = await import("@/lib/atlas/knowledge.server");
    const answer = await fetchKnowledge(clientWithCache(null) as never, "feng_shui", { spatial_entity: "kitchen" });
    expect(answer).toMatchObject({ freshness: "unavailable", guidance: [], knowledgeVersion: "none" });
    expect(guidancePromptLines(answer)).toEqual([]);
  });

  it("carries Atlas's own unavailable reasons and invents none of its own", async () => {
    atlas.ask.mockResolvedValue({
      ok: true,
      data: {
        contract: "atlas-knowledge/v1",
        domain: "feng_shui",
        knowledge_version: 12,
        generated_at: "2026-08-28T00:00:00.000Z",
        items: [],
        unavailable: [{ reason: "no_reviewed_knowledge", detail: "bagua_overlay is not reviewed" }],
        notes: "",
      },
    });
    const { fetchKnowledge, guidancePromptLines } = await import("@/lib/atlas/knowledge.server");
    const answer = await fetchKnowledge(clientWithCache(null) as never, "feng_shui", { spatial_entity: "kitchen" });
    expect(answer.guidance).toEqual([]);
    expect(answer.unavailable).toEqual([
      { reason: "no_reviewed_knowledge", detail: "bagua_overlay is not reviewed" },
    ]);
    expect(guidancePromptLines(answer)).toEqual([]);
  });

  it("a contract or domain mismatch is not an answer, and is never cached", async () => {
    atlas.ask.mockResolvedValue({
      ok: true,
      data: {
        contract: "atlas-knowledge/v2",
        domain: "feng_shui",
        knowledge_version: 13,
        generated_at: "2026-08-28T00:00:00.000Z",
        items: [{ id: "g-9" }],
        unavailable: [],
        notes: "",
      },
    });
    const { fetchKnowledge } = await import("@/lib/atlas/knowledge.server");
    const client = clientWithCache(null);
    const answer = await fetchKnowledge(client as never, "feng_shui", { spatial_entity: "kitchen" });
    expect(answer).toMatchObject({ freshness: "unavailable", guidance: [] });
    expect(answer.unavailable[0]!.reason).toBe("contract_unsupported");
    expect(answer.unavailable[0]!.detail).toContain("atlas-knowledge/v2");
    expect(opsFor(client, "atlas_knowledge_cache", "insert")).toHaveLength(0);
  });

  it("a mismatch with a stale copy on hand falls back rather than adapting the shape", async () => {
    atlas.ask.mockResolvedValue({
      ok: true,
      data: {
        contract: "atlas-knowledge/v9",
        domain: "other",
        knowledge_version: 14,
        generated_at: "2026-08-28T00:00:00.000Z",
        items: [],
        unavailable: [],
        notes: "",
      },
    });
    const { fetchKnowledge } = await import("@/lib/atlas/knowledge.server");
    const answer = await fetchKnowledge(clientWithCache(stale()) as never, "feng_shui", { spatial_entity: "kitchen" });
    expect(answer).toMatchObject({ freshness: "stale_cache", guidance });
  });
});

describe("Atlas identity conflicts", () => {
  const input = { entityType: "property", entityId: "11111111-1111-1111-1111-111111111111", confidence: 0.6 };

  beforeEach(() => {
    atlas.register.mockReset();
    atlas.enabled.mockReturnValue(true);
  });

  it("never re-registers a record that already carries an Atlas identity", async () => {
    const client = createFakeSupabase(() => ({
      data: { id: "map-1", external_id: "hf_property_x", atlas_entity_id: "atlas-1", sync_status: "synced", attempts: 1 },
      error: null,
    }));
    const { ensureAtlasEntity } = await import("@/lib/atlas/registry.server");
    expect(await ensureAtlasEntity(client as never, input)).toMatchObject({ atlasEntityId: "atlas-1", status: "synced" });
    expect(atlas.register).not.toHaveBeenCalled();
  });

  it("writes an Atlas identity only where none exists yet", async () => {
    atlas.register.mockResolvedValue({ ok: true, data: { atlas_entity_id: "atlas-2" } });
    const client = createFakeSupabase((op) =>
      op.op === "insert"
        ? { data: { id: "map-1", external_id: "hf_property_x", atlas_entity_id: null, sync_status: "pending", attempts: 0 }, error: null }
        : { data: null, error: null },
    );
    const { ensureAtlasEntity } = await import("@/lib/atlas/registry.server");
    await ensureAtlasEntity(client as never, input);
    const update = opsFor(client, "atlas_entity_map", "update")[0]!;
    expect(update.filters).toEqual(
      expect.arrayContaining([{ kind: "is", column: "atlas_entity_id", value: null }]),
    );
  });

  it("records divergence as its own state, leaving reconciliation to a person", async () => {
    // Current Atlas answers a conflicting identity with a 409 refusal, not a
    // body field: the same external identity already belongs to another kind.
    atlas.register.mockResolvedValue({
      ok: false,
      retryable: false,
      status: 409,
      error: "Atlas 409: external identity already mapped to a different kind",
    });
    const client = createFakeSupabase((op) =>
      op.op === "insert"
        ? { data: { id: "map-1", external_id: "hf_property_x", atlas_entity_id: null, sync_status: "pending", attempts: 0 }, error: null }
        : { data: null, error: null },
    );
    const { ensureAtlasEntity } = await import("@/lib/atlas/registry.server");
    expect(await ensureAtlasEntity(client as never, input)).toMatchObject({ status: "diverged" });
    expect(opsFor(client, "atlas_entity_map", "update")[0]!.payload).toMatchObject({ sync_status: "diverged" });
  });

  it("with sync off, no identity is required and nothing is sent", async () => {
    atlas.enabled.mockReturnValue(false);
    const client = createFakeSupabase((op) =>
      op.op === "insert"
        ? { data: { id: "map-1", external_id: "hf_property_x", atlas_entity_id: null, sync_status: "local", attempts: 0 }, error: null }
        : { data: null, error: null },
    );
    const { ensureAtlasEntity } = await import("@/lib/atlas/registry.server");
    expect(await ensureAtlasEntity(client as never, input)).toMatchObject({ status: "local", atlasEntityId: null });
    expect(atlas.register).not.toHaveBeenCalled();
  });
});
