/**
 * Home Flow's side of the Atlas boundary: endpoints, origin, and the contract
 * ids re-exported from the vendored contracts.
 *
 * What this file used to be — hand-authored request and response types — was
 * the drift. The shapes now live in `src/contracts/**`, copied verbatim from
 * Atlas, and the translation lives in `./adapters`. Nothing here may invent a
 * wire field again.
 */
import { EXTERNAL_ENTITY_CONTRACT } from "@/contracts/atlas-entity/v1";
import { EVENT_INGEST_CONTRACT } from "@/contracts/atlas-event/v1";
import { ATLAS_KNOWLEDGE_CONTRACT } from "@/contracts/atlas-knowledge/v1";

export const ATLAS_CONTRACTS = {
  entity: EXTERNAL_ENTITY_CONTRACT,
  event: EVENT_INGEST_CONTRACT,
  knowledge: ATLAS_KNOWLEDGE_CONTRACT,
} as const;

export const ATLAS_ENDPOINTS = {
  entities: "/api/public/v1/entities",
  events: "/api/public/v1/events",
  knowledge: "/api/public/v1/knowledge",
} as const;

/**
 * The system Home Flow's own references are minted under. It is not a wire
 * field — current Atlas identifies the caller by its gateway token — but it
 * keeps every masked reference stable and Home Flow-scoped.
 */
export const ATLAS_ORIGIN = "home_flow" as const;

/** Home Flow's own event name for a homeowner's verdict on Atlas guidance. */
export const ATLAS_OUTCOME_EVENT = "home_flow.outcome_reported" as const;

export type AtlasOutcomeVerdict = "helped" | "not_relevant" | "wrong";
