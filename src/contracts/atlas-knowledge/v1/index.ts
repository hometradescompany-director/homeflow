/**
 * atlas-knowledge/v1 — the versioned Atlas → consumer knowledge contract.
 *
 * This file is the boundary. It is pure, client-safe and dependency-free so
 * that a consuming product (Home Flow) can copy it verbatim and compile
 * against the same shapes without importing anything else from Atlas.
 *
 * Rules encoded here, not merely documented:
 *  - A request carries *shape* only. No address, no photograph, no owner,
 *    no property identifier. The only cross-boundary identifier permitted is
 *    an opaque pseudonymous `subject_ref`.
 *  - Traditions and schools are never merged. Every item names its own.
 *  - Evidence type is always explicit; nothing is presented as established
 *    unless its evidence type says so.
 *  - Unavailability is stated, never returned as an empty list.
 */

export const ATLAS_KNOWLEDGE_CONTRACT = "atlas-knowledge/v1" as const;
export type AtlasKnowledgeContract = typeof ATLAS_KNOWLEDGE_CONTRACT;

/** Contract versions this Atlas build will answer for. Newest first. */
export const SUPPORTED_CONTRACTS = ["atlas-knowledge/v1"] as const;

export type KnowledgeDomainSlug = "feng_shui";

export type EvidenceType =
  | "traditional_claim"
  | "modern_design_interpretation"
  | "empirical_finding"
  | "calculation"
  | "hypothesis"
  | "unknown";

/** Only these two ever leave Atlas. Draft and under_review stay inside. */
export type ExposedReviewState = "approved" | "labelled";
export const EXPOSED_REVIEW_STATES: ExposedReviewState[] = ["approved", "labelled"];

export interface ConfidenceReading {
  aggregate: number;
  source_quality: number;
  corroboration: number;
  recency: number;
  directness: number;
}

export interface ProvenanceReference {
  source_id: string | null;
  citation: string | null;
  publisher: string | null;
  retrieved_at: string | null;
  quoted_passage: string | null;
  translation_note: string | null;
}

export interface KnowledgeItem {
  id: string;
  claim_normalised: string;
  claim_original: string | null;
  claim_original_language: string | null;
  tradition: string | null;
  school: string | null;
  spatial_entity: string;
  orientation: string | null;
  orientation_dependent: boolean;
  environment_context: string | null;
  intended_outcome: string | null;
  evidence_type: EvidenceType;
  confidence: ConfidenceReading;
  uncertainty_note: string | null;
  cultural_context: string | null;
  testability: string;
  contradicts: string[];
  provenance: ProvenanceReference[];
  review_state: ExposedReviewState;
  version: number;
}

export interface KnowledgeQuery {
  spatial_entity: string;
  orientation?: string;
  environment?: string;
  intended_outcome?: string;
}

export interface KnowledgeRequest {
  contract: AtlasKnowledgeContract;
  domain: KnowledgeDomainSlug | string;
  query: KnowledgeQuery;
  traditions?: string[];
  min_review_state?: ExposedReviewState;
  /** Opaque pseudonymous reference. Never a property id, address or person. */
  subject_ref?: string;
  limit?: number;
}

export type UnavailableReason =
  | "domain_disabled"
  | "domain_unknown"
  | "no_reviewed_knowledge"
  | "tradition_not_researched"
  | "contract_unsupported";

export interface UnavailableNote {
  reason: UnavailableReason;
  detail: string;
}

export interface KnowledgeResponse {
  contract: AtlasKnowledgeContract;
  domain: string;
  knowledge_version: number;
  generated_at: string;
  items: KnowledgeItem[];
  unavailable: UnavailableNote[];
  notes: string;
}

/** Thrown for anything the caller can fix. Carries an HTTP-ish status. */
export class KnowledgeContractError extends Error {
  readonly status: number;
  readonly field: string | undefined;
  constructor(message: string, status = 400, field?: string) {
    super(message);
    this.name = "KnowledgeContractError";
    this.status = status;
    this.field = field;
  }
}

/** An opaque subject reference: lowercase token, no punctuation that could carry an address. */
export const SUBJECT_REF_PATTERN = /^[a-z0-9_:-]{8,128}$/;

/**
 * Fields a consumer must never send. Presence is refused loudly rather than
 * stripped quietly — a silent strip teaches the caller nothing.
 */
export const FORBIDDEN_REQUEST_FIELDS = [
  "address",
  "formatted_address",
  "place_id",
  "latitude",
  "longitude",
  "lat",
  "lng",
  "photo",
  "photo_url",
  "image",
  "property_id",
  "owner_id",
  "user_id",
  "email",
  "phone",
  "name",
] as const;

function str(value: unknown, field: string, max: number, required: boolean): string | undefined {
  if (value === undefined || value === null || value === "") {
    if (required) throw new KnowledgeContractError(`${field} is required`, 400, field);
    return undefined;
  }
  if (typeof value !== "string") throw new KnowledgeContractError(`${field} must be a string`, 400, field);
  const trimmed = value.trim();
  if (required && !trimmed) throw new KnowledgeContractError(`${field} is required`, 400, field);
  if (trimmed.length > max) throw new KnowledgeContractError(`${field} is longer than ${max} characters`, 400, field);
  return trimmed;
}

/** Validate an untrusted body into a request. Privacy is enforced here. */
export function parseKnowledgeRequest(body: unknown): KnowledgeRequest {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    throw new KnowledgeContractError("A JSON object body is required", 400);
  }
  const raw = body as Record<string, unknown>;
  const query = (raw["query"] ?? {}) as Record<string, unknown>;

  for (const scope of [raw, query]) {
    for (const forbidden of FORBIDDEN_REQUEST_FIELDS) {
      if (scope[forbidden] !== undefined) {
        throw new KnowledgeContractError(
          `"${forbidden}" must not cross the knowledge boundary. Send shape only, plus an opaque subject_ref.`,
          422,
          forbidden,
        );
      }
    }
  }

  const contract = str(raw["contract"], "contract", 60, true)!;
  if (!(SUPPORTED_CONTRACTS as readonly string[]).includes(contract)) {
    throw new KnowledgeContractError(
      `Unsupported contract "${contract}". This Atlas serves: ${SUPPORTED_CONTRACTS.join(", ")}`,
      409,
      "contract",
    );
  }

  const subjectRef = str(raw["subject_ref"], "subject_ref", 128, false);
  if (subjectRef && !SUBJECT_REF_PATTERN.test(subjectRef)) {
    throw new KnowledgeContractError(
      "subject_ref must be an opaque pseudonymous token (a-z, 0-9, _ : -, 8–128 chars)",
      422,
      "subject_ref",
    );
  }

  const minReview = str(raw["min_review_state"], "min_review_state", 20, false) ?? "approved";
  if (!EXPOSED_REVIEW_STATES.includes(minReview as ExposedReviewState)) {
    throw new KnowledgeContractError(
      `min_review_state must be one of: ${EXPOSED_REVIEW_STATES.join(", ")}`,
      400,
      "min_review_state",
    );
  }

  const traditionsRaw = raw["traditions"];
  let traditions: string[] | undefined;
  if (traditionsRaw !== undefined) {
    if (!Array.isArray(traditionsRaw)) throw new KnowledgeContractError("traditions must be an array", 400, "traditions");
    if (traditionsRaw.length > 20) throw new KnowledgeContractError("traditions may name at most 20 schools", 400, "traditions");
    traditions = traditionsRaw.map((t, i) => str(t, `traditions[${i}]`, 80, true)!);
  }

  const limitRaw = raw["limit"];
  const limit = limitRaw === undefined ? 50 : Number(limitRaw);
  if (!Number.isFinite(limit) || limit < 1 || limit > 200) {
    throw new KnowledgeContractError("limit must be between 1 and 200", 400, "limit");
  }

  return {
    contract: ATLAS_KNOWLEDGE_CONTRACT,
    domain: str(raw["domain"], "domain", 60, true)!,
    query: {
      spatial_entity: str(query["spatial_entity"], "query.spatial_entity", 80, true)!,
      ...(str(query["orientation"], "query.orientation", 40, false) !== undefined
        ? { orientation: str(query["orientation"], "query.orientation", 40, false)! }
        : {}),
      ...(str(query["environment"], "query.environment", 120, false) !== undefined
        ? { environment: str(query["environment"], "query.environment", 120, false)! }
        : {}),
      ...(str(query["intended_outcome"], "query.intended_outcome", 120, false) !== undefined
        ? { intended_outcome: str(query["intended_outcome"], "query.intended_outcome", 120, false)! }
        : {}),
    },
    ...(traditions ? { traditions } : {}),
    min_review_state: minReview as ExposedReviewState,
    ...(subjectRef ? { subject_ref: subjectRef } : {}),
    limit: Math.floor(limit),
  };
}

/**
 * Map an Atlas four-dimension confidence reading onto a consumer's simpler
 * scale without pretending the extra resolution survives the trip.
 */
export function toSimpleConfidence(c: ConfidenceReading): "inferred" | "observed" | "corroborated" | "established" {
  if (c.aggregate >= 0.85 && c.source_quality >= 0.7 && c.corroboration >= 0.7) return "established";
  if (c.aggregate >= 0.65) return "corroborated";
  if (c.aggregate >= 0.4) return "observed";
  return "inferred";
}

/** Presentation guard: only empirical findings may be described as evidenced. */
export function isEvidenceBacked(item: Pick<KnowledgeItem, "evidence_type">): boolean {
  return item.evidence_type === "empirical_finding";
}
