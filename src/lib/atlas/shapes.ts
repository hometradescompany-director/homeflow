/**
 * Canonical Atlas wire shapes. Pure, deterministic, no I/O.
 *
 * `describeShape` reduces a request to field paths and value types — never
 * values, which are masked references that differ every run. The fixtures below
 * are the shapes Home Flow claims to produce; `docs/atlas/wire-shapes.json`
 * holds the committed copy, and a drift test compares the two byte-for-byte so
 * that adding a field to an outbound request is always a decision.
 */
import type { EntityRegistrationRequest } from "@/contracts/atlas-entity/v1";
import type { EventIngestRequest } from "@/contracts/atlas-event/v1";

import { buildEntityRegistration, buildEventRequest } from "./adapters";

/** A fixed masked reference: the real one is an HMAC, this is its shape. */
const MASKED_ELEMENT = "hf_twin_element_0123456789abcdef0123456789abcdef";
const MASKED_OBSERVATION = "hf_room_observation_fedcba9876543210fedcba9876543210";
const FIXED_EVENT_ID = "3f2504e0-4f89-41d3-9a0c-0305e82c3301";
const FIXED_OCCURRED_AT = "2026-01-01T00:00:00.000Z";

function typeOf(value: unknown): string {
  if (value === null) return "null";
  if (Array.isArray(value)) return "array";
  return typeof value;
}

/** Field path → value type, sorted, so two shapes compare as plain text. */
export function describeShape(value: unknown, prefix = ""): Record<string, string> {
  const shape: Record<string, string> = {};
  const walk = (node: unknown, path: string, depth: number) => {
    if (depth > 6) return;
    if (node && typeof node === "object" && !Array.isArray(node)) {
      if (path) shape[path] = "object";
      for (const [key, entry] of Object.entries(node as Record<string, unknown>)) {
        walk(entry, path ? `${path}.${key}` : key, depth + 1);
      }
      return;
    }
    shape[path] = typeOf(node);
  };
  walk(value, prefix, 0);
  return Object.fromEntries(Object.keys(shape).sort().map((key) => [key, shape[key]!]));
}

/** The entity registration Home Flow sends for a room. */
export function canonicalEntityRequest(): EntityRegistrationRequest {
  const built = buildEntityRegistration({
    entityType: "twin_element",
    externalId: MASKED_ELEMENT,
    attributes: {
      kind: "room",
      proposed_room_type: "kitchen",
      read_from: "client_upload",
      confidence: 0.9,
      stewardship_boundary: "home_flow",
      observed_at: FIXED_OCCURRED_AT,
      parent_ref: MASKED_ELEMENT,
    },
  });
  if (!built.ok) throw new Error(`Canonical entity request is invalid: ${built.problems.join("; ")}`);
  return built.request;
}

/** The room_observation event Home Flow sends, since Atlas registers no kind for it. */
export function canonicalEventRequest(): EventIngestRequest {
  return buildEventRequest({
    eventId: FIXED_EVENT_ID,
    name: "home_flow.observation_recorded",
    occurredAt: FIXED_OCCURRED_AT,
    subjectRef: MASKED_OBSERVATION,
    atlasEntityId: null,
    sourceSequence: 1,
    payload: {
      observation_kind: "natural_light",
      statement: "The room reads dim through the afternoon.",
      basis: "Single client-supplied frame.",
      subject_entity_type: "room_observation",
      parent_ref: MASKED_ELEMENT,
      parent_entity_type: "twin_element",
      confidence: 0.6,
      // A masked reference to the upload the observation was read from.
      source_evidence_ref: "hf_property_evidence_00112233445566778899aabbccddeeff",
    },
  });
}

/** The committed snapshot's exact structure. */
export type WireShapeSnapshot = {
  entity: Record<string, string>;
  event: Record<string, string>;
};

export function currentWireShapes(): WireShapeSnapshot {
  return {
    entity: describeShape(canonicalEntityRequest()),
    event: describeShape(canonicalEventRequest()),
  };
}

export function serialiseWireShapes(shapes: WireShapeSnapshot = currentWireShapes()): string {
  return `${JSON.stringify(shapes, null, 2)}\n`;
}
