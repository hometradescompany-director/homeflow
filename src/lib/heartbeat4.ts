/**
 * Heartbeat4 — the bounded Atlas inheritance for Home Flow.
 *
 * This module carries the *conventions* only: identity, entity types,
 * provenance, confidence, stewardship and sync status. It does not
 * reproduce Atlas and it does not govern it. Atlas remains the parent
 * system and eventual continuity authority; Home Flow owns the property
 * experience and speaks a shape Atlas will recognise when connected.
 *
 * Client-safe: no transport, no secrets, no database access.
 */

export const HEARTBEAT4_VERSION = "heartbeat4/v1" as const;

/** Stewardship boundary — who is responsible for the record. */
export const STEWARDSHIP = {
  homeFlow: "home_flow",
  atlas: "atlas",
  client: "client",
} as const;
export type Stewardship = (typeof STEWARDSHIP)[keyof typeof STEWARDSHIP];

/** Entity types Home Flow owns. Registry-compatible naming. */
export const ENTITY_TYPES = {
  property: "property",
  propertyEvidence: "property_evidence",
  twinElement: "twin_element",
  materialIdentity: "material_identity",
  materialSource: "material_source",
  materialApplication: "material_application",
  propertyEvent: "property_event",
  roomObservation: "room_observation",
  renovationPathway: "renovation_pathway",
} as const;
export type EntityType = (typeof ENTITY_TYPES)[keyof typeof ENTITY_TYPES];

/**
 * `failed` means delivery ran out of attempts; `diverged` means Atlas holds a
 * conflicting record. They are different problems and need different answers,
 * so they are different states.
 */
export type AtlasSyncStatus = "local" | "pending" | "synced" | "diverged" | "failed";

export type EvidenceSource =
  | "street_view"
  | "aerial"
  | "client_upload"
  | "ai_render"
  | "council_plan"
  | "lidar"
  | "other";

/**
 * Confidence is explicit everywhere. A twin built from a single street
 * view frame is not the same claim as one the homeowner corrected.
 */
export const CONFIDENCE = {
  inferred: 0.35,
  observed: 0.6,
  corrected: 0.85,
  verified: 1,
} as const;

export function confidenceLabel(value: number): string {
  if (value >= CONFIDENCE.verified) return "Verified";
  if (value >= CONFIDENCE.corrected) return "Confirmed by you";
  if (value >= CONFIDENCE.observed) return "Observed";
  return "Inferred";
}

/** Provenance travels with the record, never in a separate audit silo. */
export type Provenance = {
  heartbeat: typeof HEARTBEAT4_VERSION;
  capturedBy: string;
  capturedAt: string;
  reference?: string;
  note?: string;
};

export function provenance(capturedBy: string, extra?: Partial<Provenance>): Provenance {
  return {
    heartbeat: HEARTBEAT4_VERSION,
    capturedBy,
    capturedAt: new Date().toISOString(),
    ...extra,
  };
}

/** The envelope every Home Flow entity can carry into Atlas. */
export type AtlasEnvelope = {
  id: string;
  entity_type: EntityType | string;
  provenance: Provenance | Record<string, unknown>;
  confidence: number;
  stewardship_boundary: string;
  atlas_entity_id?: string | null;
  atlas_sync_status?: AtlasSyncStatus;
};

export function envelope(args: {
  entityType: EntityType;
  capturedBy: string;
  confidence?: number;
  stewardship?: Stewardship;
  reference?: string;
}) {
  return {
    entity_type: args.entityType,
    provenance: provenance(args.capturedBy, args.reference ? { reference: args.reference } : undefined),
    confidence: args.confidence ?? CONFIDENCE.inferred,
    stewardship_boundary: args.stewardship ?? STEWARDSHIP.homeFlow,
    atlas_sync_status: "local" as AtlasSyncStatus,
  };
}

/** Event names are the vocabulary Atlas will reconcile against. */
export const EVENTS = {
  propertyRegistered: "property.registered",
  evidenceCaptured: "property.evidence_captured",
  twinSeeded: "twin.seeded",
  twinElementMoved: "twin.element_moved",
  twinElementResized: "twin.element_resized",
  twinElementAdded: "twin.element_added",
  twinElementRemoved: "twin.element_removed",
  materialApplied: "material.applied",
  materialCleared: "material.cleared",
  themeApplied: "theme.applied",
  renderGenerated: "twin.render_generated",
  anchorSelected: "property.anchor_selected",
  heroSelected: "twin.hero_selected",
  renderRated: "twin.render_rated",
  scheduleExported: "material.schedule_exported",
  roomIdentified: "room.identified",
  observationRecorded: "room.observation_recorded",
  pathwayProposed: "room.pathway_proposed",
  pathwayChosen: "room.pathway_chosen",
  propertyShared: "property.shared",
} as const;
export type EventName = (typeof EVENTS)[keyof typeof EVENTS];