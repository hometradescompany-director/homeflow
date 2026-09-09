/**
 * The shared Atlas ↔ Home Flow integration envelope. Pure and client-safe.
 *
 * This is the *only* shape either side reads. Home Flow's own tables, columns
 * and vocabulary stay home; Atlas's registries stay in Atlas. What crosses is
 * this envelope: an identity, a causal chain, a purpose, a provenance note and
 * a deliberately small body.
 *
 * The envelope is versioned so an older Home Flow and a newer Atlas can still
 * recognise one another and refuse honestly instead of guessing.
 */
import { z } from "zod";

export const ENVELOPE_VERSION = "1" as const;
export const ENVELOPE_CONTRACT = "integration-envelope/v1" as const;
/** Versions this build can read. A rotation of the contract, not a guess. */
export const SUPPORTED_ENVELOPE_VERSIONS = [ENVELOPE_VERSION] as const;
export const ENVELOPE_VERSION_HEADER = "X-ET-Envelope-Version" as const;

export type EnvelopeVersionNegotiation =
  | { ok: true; version: string }
  | {
      ok: false;
      reason: "envelope_version_missing" | "envelope_version_unsupported";
      declared: string | null;
      expected: {
        contract: string;
        supported_versions: string[];
        version_field: "event_version";
        version_header: string;
      };
    };

/**
 * Decide whether this build can read the arriving contract before any of its
 * body is trusted. A refusal states exactly what was expected, so the other
 * side can correct itself without asking anyone.
 */
export function expectedEnvelopeContract() {
  return {
    contract: ENVELOPE_CONTRACT,
    supported_versions: [...SUPPORTED_ENVELOPE_VERSIONS],
    version_field: "event_version" as const,
    version_header: ENVELOPE_VERSION_HEADER,
  };
}

export function negotiateEnvelopeVersion(declared: unknown): EnvelopeVersionNegotiation {
  const expected = expectedEnvelopeContract();
  const value = typeof declared === "string" ? declared.trim() : "";
  if (!value) return { ok: false, reason: "envelope_version_missing", declared: null, expected };
  const normalised = value.replace(/^v/i, "");
  if (!(SUPPORTED_ENVELOPE_VERSIONS as readonly string[]).includes(normalised)) {
    return { ok: false, reason: "envelope_version_unsupported", declared: value, expected };
  }
  return { ok: true, version: normalised };
}
export const HOMEFLOW_SOURCE = "home_flow" as const;
export const ATLAS_SOURCE = "atlas" as const;

/** Events Home Flow owns and emits. Atlas reacts; it does not author these. */
export const OUTBOUND_EVENT_TYPES = [
  "homeflow.submission.created",
  "homeflow.pathway.selected",
  "homeflow.photo.uploaded",
  "homeflow.photo.analysis.completed",
  "homeflow.project.updated",
  "homeflow.sync.requested",
] as const;
export type OutboundEventType = (typeof OUTBOUND_EVENT_TYPES)[number];

/** Events Atlas owns and Home Flow accepts. */
export const INBOUND_EVENT_TYPES = [
  "atlas.event.accepted",
  "atlas.sync.acknowledged",
  "atlas.processing.completed",
  "atlas.processing.refused",
  "atlas.finding.created",
  "atlas.alert.created",
  "atlas.project-state.updated",
  "atlas.resync.requested",
] as const;
export type InboundEventType = (typeof INBOUND_EVENT_TYPES)[number];

/** Why the data is moving. An event with no lawful purpose does not travel. */
export const PURPOSES = [
  "continuity",
  "governance",
  "provenance",
  "notification",
  "reconciliation",
] as const;
export type Purpose = (typeof PURPOSES)[number];

const UUID = z.string().uuid();
const ISO = z.string().refine((value) => !Number.isNaN(Date.parse(value)), "must be ISO-8601");

/**
 * Permission context is a *claim about scope*, never a credential. Home Flow
 * checks it against what the event is allowed to touch; it never trusts it as
 * proof of anything the signature has not already established.
 */
export const PermissionContextSchema = z.object({
  scopes: z.array(z.string().min(1).max(64)).max(20).default([]),
  actor_role: z.string().min(1).max(64).nullable().default(null),
  /** True when the referenced subject was authored by the customer. */
  customer_authored: z.boolean().default(false),
});
export type PermissionContext = z.infer<typeof PermissionContextSchema>;

export const ProvenanceSchema = z.object({
  origin: z.string().min(1).max(64),
  recorded_at: ISO,
  basis: z.string().min(1).max(200).optional(),
  contract: z.string().min(1).max(64).optional(),
});

export const EnvelopeSchema = z.object({
  event_id: UUID,
  event_type: z
    .string()
    .min(3)
    .max(120)
    .regex(/^[a-z0-9]+(?:[.\-][a-z0-9]+)*$/, "event_type must be a dotted lowercase name"),
  event_version: z.string().min(1).max(8),
  occurred_at: ISO,
  source: z.string().min(1).max(64),
  destination: z.string().min(1).max(64),
  subject_type: z.string().min(1).max(64).nullable().default(null),
  /** An opaque pseudonymous reference. Never a raw local id, never an address. */
  subject_id: z.string().min(1).max(200).nullable().default(null),
  correlation_id: UUID,
  causation_id: UUID.nullable().default(null),
  idempotency_key: z.string().min(8).max(200),
  actor_ref: z.string().min(1).max(200).nullable().default(null),
  workspace_ref: z.string().min(1).max(200).nullable().default(null),
  purpose: z.enum(PURPOSES),
  permission_context: PermissionContextSchema,
  provenance: ProvenanceSchema,
  data: z.record(z.unknown()).default({}),
});
export type IntegrationEnvelope = z.infer<typeof EnvelopeSchema>;

/** Envelope Home Flow will accept from Atlas: right direction, known type. */
export const InboundEnvelopeSchema = EnvelopeSchema.extend({
  event_type: z.enum(INBOUND_EVENT_TYPES),
  source: z.literal(ATLAS_SOURCE),
  destination: z.literal(HOMEFLOW_SOURCE),
});

/**
 * Keys that must never appear in an envelope body, whatever nests them.
 * Applied in both directions: Home Flow neither sends nor stores them.
 */
const FORBIDDEN_DATA_KEY =
  /(address|street|suburb|postcode|owner|occupant|resident|tenant_name|client_name|customer_name|email|phone|mobile|latitude|longitude|coordinate|photo|image|thumbnail|storage_path|signed_url|secret|token|api_key|password)/i;

export function forbiddenDataPaths(value: unknown, prefix = "data"): string[] {
  if (!value || typeof value !== "object") return [];
  const hits: string[] = [];
  for (const [key, nested] of Object.entries(value as Record<string, unknown>)) {
    const path = `${prefix}.${key}`;
    if (FORBIDDEN_DATA_KEY.test(key)) hits.push(path);
    if (nested && typeof nested === "object") hits.push(...forbiddenDataPaths(nested, path));
  }
  return hits;
}

/** A redacted view for logs and the health panel: shapes, never values. */
export function redactEnvelope(envelope: IntegrationEnvelope) {
  return {
    event_id: envelope.event_id,
    event_type: envelope.event_type,
    event_version: envelope.event_version,
    occurred_at: envelope.occurred_at,
    source: envelope.source,
    destination: envelope.destination,
    correlation_id: envelope.correlation_id,
    causation_id: envelope.causation_id,
    purpose: envelope.purpose,
    subject_type: envelope.subject_type,
    data_keys: Object.keys(envelope.data ?? {}).sort(),
  };
}
