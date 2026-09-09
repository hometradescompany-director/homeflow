/**
 * The Home Flow → Atlas boundary adapters. Pure, client-safe, no I/O.
 *
 * This file is the only place where Home Flow's own vocabulary is translated
 * into Atlas's published wire shapes. The vendored contracts under
 * `src/contracts/**` are never edited to fit Home Flow; the translation goes
 * this way instead, so a contract change shows up here as a compile error
 * rather than as a silently wrong packet.
 *
 * Nothing here mints a reference or reads the environment: masking happens in
 * `subject-ref.server.ts` and the caller passes the masked value in.
 */
import {
  EXTERNAL_ENTITY_CONTRACT,
  EXTERNAL_ID_PATTERN,
  EXTERNAL_TYPE_PATTERN,
  FORBIDDEN_ENTITY_FIELDS,
  REGISTERABLE_ENTITY_KINDS,
  type EntityRegistrationRequest,
  type RegisterableEntityKind,
} from "@/contracts/atlas-entity/v1";
import {
  EVENT_INGEST_CONTRACT,
  EVENT_NAME_PATTERN,
  FORBIDDEN_EVENT_FIELDS,
  SUBJECT_REF_PATTERN as EVENT_SUBJECT_REF_PATTERN,
  UUID_PATTERN,
  type EventIngestRequest,
} from "@/contracts/atlas-event/v1";
import {
  ATLAS_KNOWLEDGE_CONTRACT,
  toSimpleConfidence,
  isEvidenceBacked,
  type ConfidenceReading,
  type ExposedReviewState,
  type KnowledgeItem,
  type KnowledgeQuery,
  type KnowledgeRequest,
} from "@/contracts/atlas-knowledge/v1";

export type Built<T> = { ok: true; request: T } | { ok: false; problems: string[] };

// ---------------------------------------------------------------- entities

/**
 * Home Flow's entity types are its own. Atlas registers a small, deliberate
 * set of kinds, so the mapping is explicit and deny-by-default: an unmapped
 * local type is refused rather than guessed into the nearest kind.
 */
export const HOMEFLOW_ENTITY_KIND: Record<string, RegisterableEntityKind> = {
  property: "property",
  twin_element: "space",
  material_identity: "asset",
  material_application: "asset",
  material_source: "asset",
  renovation_pathway: "project",
};

/** `homeflow_<local type>` — declares whose identifier this is, reveals nothing. */
export function externalTypeFor(entityType: string): string {
  return `homeflow_${entityType}`;
}

/**
 * Home Flow's own key rule, stricter than Atlas's list.
 *
 * Atlas names the fields it refuses; a sender that only checks those names
 * still leaks through a near-miss like `street_address` or `owner`. Anything
 * that reads like a place, a person or a file stays home.
 */
const IDENTIFYING_KEY = /(address|street|suburb|postcode|place|owner|occupant|resident|tenant|client|customer|email|phone|mobile|contact|name|latitude|longitude|coordinate|geo|photo|image|thumbnail|url|uri|path)/;

/** ...and the same judgement applied to values, whatever key carries them. */
const IDENTIFYING_VALUE: RegExp[] = [
  /[\w.+-]+@[\w-]+\.[\w.-]+/,
  /https?:\/\//i,
  /\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/i,
  /\b\d+\s+[A-Za-z][a-z]+\s+(?:Street|St|Road|Rd|Avenue|Ave|Drive|Dr|Lane|Ln|Court|Ct|Place|Pl|Parade|Pde|Terrace|Tce|Crescent|Cres|Highway|Hwy)\b/i,
  /(?:\+61|\b0)[\s-]?\d(?:[\s-]?\d){7,9}\b/,
  /[\w-]+\/[\w-]+\.(?:jpe?g|png|webp|heic|pdf)/i,
];

function sanitiseMetadata(
  attributes: Record<string, unknown>,
  problems: string[],
): Record<string, string | number | boolean> {
  const metadata: Record<string, string | number | boolean> = {};
  for (const [key, value] of Object.entries(attributes)) {
    const lower = key.toLowerCase();
    if ((FORBIDDEN_ENTITY_FIELDS as readonly string[]).includes(lower)) continue;
    if (IDENTIFYING_KEY.test(lower)) continue;
    if (!EXTERNAL_TYPE_PATTERN.test(lower)) continue;
    if (value === null || value === undefined) continue;
    if (typeof value === "string") {
      if (!value.trim()) continue;
      if (IDENTIFYING_VALUE.some((pattern) => pattern.test(value))) continue;
      metadata[lower] = value.slice(0, 200);
    } else if (typeof value === "number" || typeof value === "boolean") {
      metadata[lower] = value;
    }
    // Anything structured is descriptive detail Atlas did not ask for; it stays home.
  }
  const keys = Object.keys(metadata);
  if (keys.length > 20) {
    for (const key of keys.slice(20)) delete metadata[key];
    problems.push("metadata was trimmed to 20 keys");
  }
  return metadata;
}

export type EntityAdapterInput = {
  /** Home Flow's own entity type, e.g. `twin_element`. */
  entityType: string;
  /** Already-masked, opaque external id. Never a raw local id. */
  externalId: string;
  /** Already-scrubbed descriptors. Non-scalars and forbidden keys are dropped here. */
  attributes?: Record<string, unknown>;
};

export function buildEntityRegistration(
  input: EntityAdapterInput,
): Built<EntityRegistrationRequest> {
  const problems: string[] = [];
  const kind = HOMEFLOW_ENTITY_KIND[input.entityType];
  if (!kind) {
    return {
      ok: false,
      problems: [
        `"${input.entityType}" has no Atlas entity kind. Atlas registers: ${REGISTERABLE_ENTITY_KINDS.join(", ")}`,
      ],
    };
  }

  const externalType = externalTypeFor(input.entityType);
  if (!EXTERNAL_TYPE_PATTERN.test(externalType)) problems.push(`external_type "${externalType}" is not a slug`);
  if (!EXTERNAL_ID_PATTERN.test(input.externalId)) {
    problems.push("external_id is not an opaque pseudonymous token");
  }

  const metadata = sanitiseMetadata(input.attributes ?? {}, []);
  if (problems.length > 0) return { ok: false, problems };

  return {
    ok: true,
    request: {
      contract: EXTERNAL_ENTITY_CONTRACT,
      external_type: externalType,
      external_id: input.externalId,
      atlas_entity_kind: kind,
      metadata,
    },
  };
}

// ------------------------------------------------------------------ events

export type EventAdapterInput = {
  /** Home Flow's own event row id. Atlas de-duplicates on it, so it must be the UUID. */
  eventId: string;
  /** Home Flow's event name, unchanged: it is the vocabulary Atlas reconciles against. */
  name: string;
  occurredAt: string;
  /** Already-masked subject reference. */
  subjectRef: string | null;
  /** An Atlas identity, when Home Flow already holds one for this subject. */
  atlasEntityId?: string | null;
  sourceSequence?: number | null;
  /** Already-scrubbed body. */
  payload: Record<string, unknown>;
};

/**
 * One event, one request. Atlas's current contract has no batch envelope and
 * no room for `confidence`, `subject_entity_type` or a parent reference on the
 * envelope — those are Home Flow's own and travel inside `payload`, where the
 * contract leaves the shape to the consumer.
 */
export function buildEventRequest(input: EventAdapterInput): EventIngestRequest {
  return {
    contract: EVENT_INGEST_CONTRACT,
    event_id: input.eventId,
    name: input.name,
    occurred_at: input.occurredAt,
    subject_ref: input.subjectRef ?? null,
    atlas_entity_id: input.atlasEntityId ?? null,
    source_sequence: input.sourceSequence ?? null,
    payload: input.payload,
  };
}

/** The envelope rules Atlas will apply on arrival, applied before departure. */
export function eventEnvelopeProblems(event: EventIngestRequest): string[] {
  const problems: string[] = [];
  if (event.contract !== EVENT_INGEST_CONTRACT) problems.push("contract is not atlas-event/v1");
  if (!UUID_PATTERN.test(event.event_id)) problems.push("event_id is not a stable UUID");
  if (!EVENT_NAME_PATTERN.test(event.name) || event.name.length > 120) {
    problems.push("name is not a dotted lowercase event name");
  }
  if (!event.occurred_at || Number.isNaN(Date.parse(event.occurred_at))) {
    problems.push("occurred_at is not an ISO-8601 timestamp");
  }
  if (event.subject_ref !== null && !EVENT_SUBJECT_REF_PATTERN.test(event.subject_ref)) {
    problems.push("subject_ref is not an opaque pseudonymous token");
  }
  if (event.atlas_entity_id !== null && !UUID_PATTERN.test(event.atlas_entity_id)) {
    problems.push("atlas_entity_id is not an Atlas entity identity");
  }
  if (
    event.source_sequence !== null &&
    (!Number.isInteger(event.source_sequence) || event.source_sequence < 0)
  ) {
    problems.push("source_sequence is not a non-negative integer");
  }
  if (!event.payload || typeof event.payload !== "object" || Array.isArray(event.payload)) {
    problems.push("payload is not an object");
  }
  return problems;
}

/** The registration rules Atlas will apply on arrival, applied before departure. */
export function entityRequestProblems(entity: EntityRegistrationRequest): string[] {
  const problems: string[] = [];
  if (entity.contract !== EXTERNAL_ENTITY_CONTRACT) problems.push("contract is not atlas-entity/v1");
  if (!EXTERNAL_TYPE_PATTERN.test(entity.external_type ?? "")) {
    problems.push("external_type is not a slug");
  }
  if (!EXTERNAL_ID_PATTERN.test(entity.external_id ?? "")) {
    problems.push("external_id is not an opaque pseudonymous token");
  }
  if (!REGISTERABLE_ENTITY_KINDS.includes(entity.atlas_entity_kind)) {
    problems.push(`atlas_entity_kind "${entity.atlas_entity_kind}" is not a kind Atlas registers`);
  }
  if (!entity.metadata || typeof entity.metadata !== "object" || Array.isArray(entity.metadata)) {
    problems.push("metadata is not an object");
  } else if (Object.keys(entity.metadata).length > 20) {
    problems.push("metadata carries more than 20 keys");
  }
  return problems;
}

/** Field names Atlas refuses outright, checked on our side first. */
export const FORBIDDEN_WIRE_FIELDS: readonly string[] = Array.from(
  new Set<string>([...FORBIDDEN_ENTITY_FIELDS, ...FORBIDDEN_EVENT_FIELDS]),
);

// --------------------------------------------------------------- knowledge

export type KnowledgeAdapterInput = {
  domain: string;
  query: KnowledgeQuery;
  traditions?: string[];
  minReviewState?: ExposedReviewState;
  /** Opaque pseudonymous reference, or nothing at all. */
  subjectRef?: string | null;
  limit?: number;
};

export function buildKnowledgeRequest(input: KnowledgeAdapterInput): KnowledgeRequest {
  const query: KnowledgeQuery = { spatial_entity: input.query.spatial_entity };
  if (input.query.orientation) query.orientation = input.query.orientation;
  if (input.query.environment) query.environment = input.query.environment;
  if (input.query.intended_outcome) query.intended_outcome = input.query.intended_outcome;

  return {
    contract: ATLAS_KNOWLEDGE_CONTRACT,
    domain: input.domain,
    query,
    ...(input.traditions && input.traditions.length > 0 ? { traditions: input.traditions } : {}),
    min_review_state: input.minReviewState ?? "approved",
    ...(input.subjectRef ? { subject_ref: input.subjectRef } : {}),
    limit: input.limit ?? 50,
  };
}

/**
 * A Home Flow presentation view of an Atlas item.
 *
 * `principle` and `guidance` are the two strings the walkthrough already
 * shows. They are *derived* — a label built from Atlas's own tradition and
 * spatial entity, and Atlas's own normalised claim — never authored here. Every
 * epistemic field Atlas attached travels alongside, unchanged, so nothing is
 * quietly upgraded from "traditional claim" to "established".
 */
export type AtlasGuidanceView = {
  id: string;
  principle: string;
  guidance: string;
  claim_original: string | null;
  spatial_entity: string;
  tradition: string | null;
  school: string | null;
  orientation: string | null;
  orientation_dependent: boolean;
  intended_outcome: string | null;
  evidence_type: KnowledgeItem["evidence_type"];
  /** Atlas's four dimensions, unflattened. */
  confidence: ConfidenceReading;
  /** Derived from `confidence.aggregate` by Atlas's own published helper. */
  display_confidence: "inferred" | "observed" | "corroborated" | "established";
  evidence_backed: boolean;
  uncertainty_note: string | null;
  cultural_context: string | null;
  contradicts: string[];
  provenance: KnowledgeItem["provenance"];
  review_state: ExposedReviewState;
  version: number;
};

export function toGuidanceView(item: KnowledgeItem): AtlasGuidanceView {
  const label = item.tradition ? `${item.tradition} — ${item.spatial_entity}` : item.spatial_entity;
  return {
    id: item.id,
    principle: label,
    guidance: item.claim_normalised,
    claim_original: item.claim_original,
    spatial_entity: item.spatial_entity,
    tradition: item.tradition,
    school: item.school,
    orientation: item.orientation,
    orientation_dependent: item.orientation_dependent,
    intended_outcome: item.intended_outcome,
    evidence_type: item.evidence_type,
    confidence: item.confidence,
    display_confidence: toSimpleConfidence(item.confidence),
    evidence_backed: isEvidenceBacked(item),
    uncertainty_note: item.uncertainty_note,
    cultural_context: item.cultural_context,
    contradicts: item.contradicts ?? [],
    provenance: item.provenance ?? [],
    review_state: item.review_state,
    version: item.version,
  };
}
