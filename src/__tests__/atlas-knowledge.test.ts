import { beforeEach, describe, expect, it, vi } from "vitest";

import { createFakeSupabase } from "@/test/fake-supabase";

const atlas = { askKnowledge: vi.fn(), enabled: vi.fn(() => true) };

vi.mock("@/lib/atlas/client.server", () => ({
  askKnowledge: (...args: unknown[]) => atlas.askKnowledge(...args),
  atlasSyncEnabled: () => atlas.enabled(),
}));

/** One Atlas item, in Atlas's current shape. Nothing here is Home Flow's. */
export const atlasItem = {
  id: "k-1",
  claim_normalised: "Keep the entry path clear so arrival is unobstructed.",
  claim_original: null,
  claim_original_language: null,
  tradition: "feng_shui.classical",
  school: "form_school",
  spatial_entity: "kitchen",
  orientation: null,
  orientation_dependent: false,
  environment_context: null,
  intended_outcome: "cooking",
  evidence_type: "traditional_claim" as const,
  confidence: { aggregate: 0.7, source_quality: 0.6, corroboration: 0.5, recency: 0.4, directness: 0.8 },
  uncertainty_note: "contested across schools",
  cultural_context: "Chinese classical practice",
  testability: "observational",
  contradicts: [],
  provenance: [
    {
      source_id: "s-1",
      citation: "Classic of Burial",
      publisher: null,
      retrieved_at: null,
      quoted_passage: null,
      translation_note: null,
    },
  ],
  review_state: "approved" as const,
  version: 3,
};

const view = {
  id: "k-1",
  principle: "feng_shui.classical — kitchen",
  guidance: "Keep the entry path clear so arrival is unobstructed.",
  display_confidence: "corroborated",
  evidence_type: "traditional_claim",
  review_state: "approved",
};

function cacheRow(staleAfter: string) {
  return {
    payload: { items: [{ ...view, confidence: atlasItem.confidence }], unavailable: [], notes: "", generated_at: null },
    knowledge_version: "12",
    stale_after: staleAfter,
    fetched_at: "2026-01-01",
  };
}

const kitchen = { spatial_entity: "kitchen" };

describe("Atlas knowledge cache", () => {
  beforeEach(() => {
    atlas.askKnowledge.mockReset();
    atlas.enabled.mockReturnValue(true);
  });

  it("keys identical questions identically regardless of key order or case", async () => {
    const { knowledgeKey } = await import("@/lib/atlas/knowledge.server");
    expect(knowledgeKey({ spatial_entity: "Kitchen", environment: "light,flow" })).toBe(
      knowledgeKey({ environment: "light,flow", spatial_entity: "kitchen " }),
    );
    expect(knowledgeKey({ spatial_entity: "kitchen" })).not.toBe(knowledgeKey({ spatial_entity: "bathroom" }));
  });

  it("serves fresh cache without asking Atlas", async () => {
    const future = new Date(Date.now() + 60_000).toISOString();
    const client = createFakeSupabase(() => ({ data: [cacheRow(future)], error: null }));
    const { fetchKnowledge } = await import("@/lib/atlas/knowledge.server");
    const answer = await fetchKnowledge(client as never, "feng_shui", kitchen);
    expect(answer).toMatchObject({ freshness: "cache", knowledgeVersion: "12" });
    expect(atlas.askKnowledge).not.toHaveBeenCalled();
  });

  it("refreshes stale cache from Atlas and stores the new version", async () => {
    const past = new Date(Date.now() - 60_000).toISOString();
    atlas.askKnowledge.mockResolvedValue({
      ok: true,
      data: {
        contract: "atlas-knowledge/v1",
        domain: "feng_shui",
        knowledge_version: 13,
        generated_at: "2026-08-28T00:00:00.000Z",
        items: [atlasItem],
        unavailable: [],
        notes: "one approved claim",
      },
    });
    const client = createFakeSupabase(() => ({ data: [cacheRow(past)], error: null }));
    const { fetchKnowledge } = await import("@/lib/atlas/knowledge.server");
    const answer = await fetchKnowledge(client as never, "feng_shui", kitchen);
    expect(answer).toMatchObject({ freshness: "live", knowledgeVersion: "13", notes: "one approved claim" });
    expect(answer.guidance[0]).toMatchObject(view);
  });

  it("preserves every epistemic field Atlas attached, and derives display confidence from its aggregate", async () => {
    atlas.askKnowledge.mockResolvedValue({
      ok: true,
      data: {
        contract: "atlas-knowledge/v1",
        domain: "feng_shui",
        knowledge_version: 13,
        generated_at: "2026-08-28T00:00:00.000Z",
        items: [atlasItem],
        unavailable: [],
        notes: "",
      },
    });
    const client = createFakeSupabase(() => ({ data: [], error: null }));
    const { fetchKnowledge } = await import("@/lib/atlas/knowledge.server");
    const item = (await fetchKnowledge(client as never, "feng_shui", kitchen)).guidance[0]!;

    expect(item.tradition).toBe("feng_shui.classical");
    expect(item.school).toBe("form_school");
    expect(item.evidence_type).toBe("traditional_claim");
    expect(item.evidence_backed).toBe(false);
    expect(item.uncertainty_note).toBe("contested across schools");
    expect(item.review_state).toBe("approved");
    expect(item.provenance).toEqual(atlasItem.provenance);
    // Four dimensions survive; the simple label is derived, not substituted.
    expect(item.confidence).toEqual(atlasItem.confidence);
    expect(item.display_confidence).toBe("corroborated");
    expect(item.version).toBe(3);
  });

  it("falls back to the last known copy when Atlas is unreachable", async () => {
    const past = new Date(Date.now() - 60_000).toISOString();
    atlas.askKnowledge.mockResolvedValue({ ok: false, retryable: true, status: null, error: "network" });
    const client = createFakeSupabase(() => ({ data: [cacheRow(past)], error: null }));
    const { fetchKnowledge } = await import("@/lib/atlas/knowledge.server");
    const answer = await fetchKnowledge(client as never, "feng_shui", kitchen);
    expect(answer.freshness).toBe("stale_cache");
    expect(answer.guidance[0]).toMatchObject({ id: "k-1" });
  });

  it("reports unavailable rather than inventing a claim", async () => {
    atlas.enabled.mockReturnValue(false);
    const client = createFakeSupabase(() => ({ data: [], error: null }));
    const { fetchKnowledge, guidancePromptLines } = await import("@/lib/atlas/knowledge.server");
    const answer = await fetchKnowledge(client as never, "feng_shui", kitchen);
    expect(answer).toMatchObject({ freshness: "unavailable", guidance: [], knowledgeVersion: "none" });
    expect(guidancePromptLines(answer)).toEqual([]);
  });

  it("asks Atlas in its own query vocabulary, mapped from the Home Flow room", async () => {
    atlas.askKnowledge.mockResolvedValue({ ok: false, retryable: true, status: null, error: "network" });
    const client = createFakeSupabase(() => ({ data: [], error: null }));
    const { spatialHarmonyGuidance } = await import("@/lib/atlas/knowledge.server");
    await spatialHarmonyGuidance(client as never, {
      roomType: "Open Kitchen",
      roomRole: "cooking and gathering",
      observationKinds: ["light", "flow"],
    });
    expect(atlas.askKnowledge).toHaveBeenCalledWith(
      expect.objectContaining({
        contract: "atlas-knowledge/v1",
        domain: "feng_shui",
        min_review_state: "approved",
        query: {
          spatial_entity: "open_kitchen",
          environment: "flow,light",
          intended_outcome: "cooking and gathering",
        },
      }),
    );
  });

  it("presents knowledge to the model as guidance, never as an observation", async () => {
    const { guidancePromptLines } = await import("@/lib/atlas/knowledge.server");
    const { toGuidanceView } = await import("@/lib/atlas/adapters");
    const lines = guidancePromptLines({
      domain: "feng_shui",
      knowledgeVersion: "12",
      generatedAt: null,
      guidance: [toGuidanceView(atlasItem)],
      unavailable: [],
      notes: "",
      freshness: "cache",
    });
    expect(lines[0]).toContain("not as something you observed");
    expect(lines[1]).toContain("Keep the entry path clear");
    expect(lines[1]).toContain("traditional_claim");
  });
});
