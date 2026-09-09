/**
 * Atlas knowledge, cached. Server-only.
 *
 * Knowledge belongs to Atlas: Home Flow reads it, never authors it. The cache
 * exists so a room reading can still carry that knowledge when Atlas is slow
 * or down, and so identical questions do not re-ask on every walkthrough.
 *
 * Freshness is now entirely Home Flow's own policy: current Atlas returns no
 * `stale_after`, so Home Flow times its own copy rather than pretending Atlas
 * said something about it. Cache identity includes the contract version and
 * the Atlas knowledge version, so new knowledge never hides behind an old copy.
 */
import type { SupabaseClient } from "@supabase/supabase-js";

import {
  ATLAS_KNOWLEDGE_CONTRACT,
  type ExposedReviewState,
  type KnowledgeItem,
  type KnowledgeQuery,
  type UnavailableNote,
} from "@/contracts/atlas-knowledge/v1";

import { type AtlasGuidanceView, buildKnowledgeRequest, toGuidanceView } from "./adapters";
import { askKnowledge, atlasSyncEnabled } from "./client.server";
import { knowledgeFreshnessMs } from "./config";
import { ATLAS_CONTRACTS } from "./contracts";

/** The only domain Atlas currently serves. Home Flow does not invent others. */
export const KNOWLEDGE_DOMAINS = {
  fengShui: "feng_shui",
} as const;

/**
 * How long Home Flow trusts its own copy. Local policy, not an Atlas claim, and
 * configurable through `ATLAS_KNOWLEDGE_FRESHNESS_HOURS` (default six hours).
 */
const localFreshnessMs = () => knowledgeFreshnessMs();

export type KnowledgeAnswer = {
  domain: string;
  /** Atlas's own knowledge version, carried verbatim as text. */
  knowledgeVersion: string;
  /** Atlas's timestamp for the answer, when the answer came from Atlas. */
  generatedAt: string | null;
  /** Atlas items, in a Home Flow presentation view. Never authored here. */
  guidance: AtlasGuidanceView[];
  /** Atlas's own reasons for not answering. Home Flow never supplies one. */
  unavailable: UnavailableNote[];
  /** Atlas's own notes on the answer. */
  notes: string;
  /** Where this answer came from, so the interface can be honest about it. */
  freshness: "live" | "cache" | "stale_cache" | "unavailable";
};

/** Same question, same key — order of object keys must not create a cache miss. */
export function knowledgeKey(question: Record<string, unknown>): string {
  const normalise = (value: unknown): unknown => {
    if (Array.isArray(value)) return value.map(normalise);
    if (value && typeof value === "object") {
      return Object.fromEntries(
        Object.entries(value as Record<string, unknown>)
          .filter(([, entry]) => entry !== undefined && entry !== null && entry !== "")
          .sort(([a], [b]) => a.localeCompare(b))
          .map(([key, entry]) => [key.toLowerCase(), normalise(entry)]),
      );
    }
    if (typeof value === "string") return value.trim().toLowerCase();
    return value;
  };
  return JSON.stringify(normalise(question));
}

type CachedAnswer = {
  guidance: AtlasGuidanceView[];
  unavailable: UnavailableNote[];
  notes: string;
  generatedAt: string | null;
  knowledgeVersion: string;
  stale: boolean;
};

async function readCache(client: SupabaseClient, domain: string, key: string): Promise<CachedAnswer | null> {
  const { data, error } = await client
    .from("atlas_knowledge_cache")
    .select("payload, knowledge_version, stale_after, fetched_at")
    .eq("domain", domain)
    .eq("query_key", key)
    .eq("contract_version", ATLAS_CONTRACTS.knowledge)
    .order("fetched_at", { ascending: false })
    .limit(1);
  if (error) return null;
  const row = (data ?? [])[0] as
    | { payload: unknown; knowledge_version: string; stale_after: string }
    | undefined;
  if (!row) return null;

  const payload = (row.payload ?? {}) as {
    items?: AtlasGuidanceView[];
    unavailable?: UnavailableNote[];
    notes?: string;
    generated_at?: string | null;
  };
  return {
    guidance: payload.items ?? [],
    unavailable: payload.unavailable ?? [],
    notes: payload.notes ?? "",
    generatedAt: payload.generated_at ?? null,
    knowledgeVersion: row.knowledge_version,
    stale: new Date(row.stale_after).getTime() < Date.now(),
  };
}

/** Nothing to show, and no invented claim to fill the gap. */
function nothing(domain: string, note?: UnavailableNote): KnowledgeAnswer {
  return {
    domain,
    knowledgeVersion: "none",
    generatedAt: null,
    guidance: [],
    unavailable: note ? [note] : [],
    notes: "",
    freshness: "unavailable",
  };
}

function fromCache(domain: string, cached: CachedAnswer, freshness: "cache" | "stale_cache"): KnowledgeAnswer {
  return {
    domain,
    knowledgeVersion: cached.knowledgeVersion,
    generatedAt: cached.generatedAt,
    guidance: cached.guidance,
    unavailable: cached.unavailable,
    notes: cached.notes,
    freshness,
  };
}

export type KnowledgeOptions = {
  traditions?: string[];
  minReviewState?: ExposedReviewState;
  subjectRef?: string | null;
  limit?: number;
};

/**
 * Fresh cache wins outright. Otherwise ask Atlas, and if Atlas cannot answer,
 * fall back to the last known copy rather than showing the homeowner nothing —
 * and if there is no copy either, say so.
 */
export async function fetchKnowledge(
  client: SupabaseClient,
  domain: string,
  query: KnowledgeQuery,
  options: KnowledgeOptions = {},
): Promise<KnowledgeAnswer> {
  const key = knowledgeKey({ ...query, ...options, subjectRef: undefined });
  const cached = await readCache(client, domain, key);
  if (cached && !cached.stale) return fromCache(domain, cached, "cache");

  if (!atlasSyncEnabled()) {
    return cached ? fromCache(domain, cached, "stale_cache") : nothing(domain);
  }

  const result = await askKnowledge(buildKnowledgeRequest({ domain, query, ...options }));
  if (!result.ok) {
    return cached ? fromCache(domain, cached, "stale_cache") : nothing(domain);
  }

  const answer = result.data;
  // A contract or domain mismatch is not an answer. Fall back, never adapt:
  // reshaping an unknown contract locally is how fabrication starts.
  if (answer.contract !== ATLAS_KNOWLEDGE_CONTRACT || answer.domain !== domain) {
    const note: UnavailableNote = {
      reason: "contract_unsupported",
      detail: `Atlas replied on ${answer.contract ?? "an unknown contract"} for ${answer.domain ?? "an unknown domain"}`,
    };
    return cached ? fromCache(domain, cached, "stale_cache") : nothing(domain, note);
  }
  if (!Array.isArray(answer.items)) {
    return cached
      ? fromCache(domain, cached, "stale_cache")
      : nothing(domain, { reason: "contract_unsupported", detail: "Atlas returned no items array" });
  }

  const guidance = (answer.items as KnowledgeItem[]).map(toGuidanceView);
  const unavailable = answer.unavailable ?? [];
  const knowledgeVersion = String(answer.knowledge_version);
  const generatedAt = answer.generated_at ?? null;
  const notes = answer.notes ?? "";

  await client.from("atlas_knowledge_cache").upsert(
    {
      domain,
      query_key: key,
      contract_version: ATLAS_CONTRACTS.knowledge,
      knowledge_version: knowledgeVersion,
      payload: { items: guidance, unavailable, notes, generated_at: generatedAt },
      fetched_at: new Date().toISOString(),
      // Atlas no longer states a staleness horizon, so this one is ours.
      stale_after: new Date(Date.now() + localFreshnessMs()).toISOString(),
    },
    { onConflict: "domain,query_key,contract_version,knowledge_version" },
  );

  return { domain, knowledgeVersion, generatedAt, guidance, unavailable, notes, freshness: "live" };
}

/**
 * Feng shui knowledge for one room, in Atlas's own query vocabulary.
 *
 * Home Flow's room shape is mapped explicitly: the room type is the spatial
 * entity, its role is the intended outcome, and the observation kinds describe
 * the environment. Nothing about the address, the owner or the photo goes near it.
 */
export async function spatialHarmonyGuidance(
  client: SupabaseClient,
  input: {
    roomType: string;
    roomRole: string | null;
    observationKinds: string[];
    orientation?: string | null;
    subjectRef?: string | null;
  },
) {
  const spatialEntity = input.roomType.trim().toLowerCase().replace(/\s+/g, "_");
  const query: KnowledgeQuery = { spatial_entity: spatialEntity || "room" };
  if (input.orientation) query.orientation = input.orientation;
  if (input.observationKinds.length > 0) {
    query.environment = [...input.observationKinds].sort().join(",");
  }
  if (input.roomRole) query.intended_outcome = input.roomRole;

  return fetchKnowledge(client, KNOWLEDGE_DOMAINS.fengShui, query, {
    minReviewState: "approved",
    ...(input.subjectRef ? { subjectRef: input.subjectRef } : {}),
    limit: 10,
  });
}

/**
 * Knowledge lines a prompt can carry without pretending they are observations.
 * Atlas's own tradition and evidence type travel with each line, so the model
 * cannot mistake a traditional claim for a measured fact.
 */
export function guidancePromptLines(answer: KnowledgeAnswer): string[] {
  if (answer.guidance.length === 0) return [];
  return [
    "Atlas holds the following knowledge for this kind of room. Treat it as guidance, not as something you observed:",
    ...answer.guidance
      .slice(0, 5)
      .map((entry) => `- ${entry.principle}: ${entry.guidance} (${entry.evidence_type}, ${entry.display_confidence})`),
  ];
}
