/**
 * What Home Flow knows about a room, and the three ways forward it offers.
 *
 * Client-safe: labels, tiers and readers only. No transport, no secrets.
 * Observations are never presented as fact — every one carries the evidence
 * it came from and a confidence label from the Heartbeat4 scale.
 */
import { confidenceLabel } from "./heartbeat4";

export const OBSERVATION_KINDS = [
  { id: "light", label: "Light", hint: "Where daylight comes from and what it reaches." },
  { id: "flow", label: "Flow", hint: "How people move through and between spaces." },
  { id: "storage", label: "Storage", hint: "What the room has to hold." },
  { id: "condition", label: "Condition", hint: "Wear, age and what is asking for attention." },
  { id: "proportion", label: "Proportion", hint: "Scale, ceiling height, balance of the volume." },
] as const;

export type ObservationKind = (typeof OBSERVATION_KINDS)[number]["id"];
export const OBSERVATION_KIND_IDS = OBSERVATION_KINDS.map((k) => k.id) as unknown as [
  ObservationKind,
  ...ObservationKind[],
];

export function observationKindOf(id: string | null | undefined) {
  return OBSERVATION_KINDS.find((k) => k.id === id) ?? OBSERVATION_KINDS[0];
}

export const PATHWAY_TIERS = [
  {
    id: "refresh",
    label: "Refresh",
    summary: "Keep the layout. Change the surfaces, light and dressing.",
    prompt: "a light-touch refresh: same walls and layout, new finishes, lighting and joinery fronts",
  },
  {
    id: "reconfigure",
    label: "Reconfigure",
    summary: "Keep the footprint. Move what sits inside it.",
    prompt: "a reconfiguration inside the existing footprint: relocated joinery, openings and circulation",
  },
  {
    id: "rebuild",
    label: "Rebuild",
    summary: "Change the footprint or structure to solve it properly.",
    prompt: "a structural rebuild: changed footprint, structure, roof line or openings",
  },
] as const;

export type PathwayTier = (typeof PATHWAY_TIERS)[number]["id"];
export const PATHWAY_TIER_IDS = PATHWAY_TIERS.map((t) => t.id) as unknown as [PathwayTier, ...PathwayTier[]];

export function pathwayTierOf(id: string | null | undefined) {
  return PATHWAY_TIERS.find((t) => t.id === id) ?? PATHWAY_TIERS[0];
}

/** The rooms the demo walk offers. The owner's correction always outranks the model. */
export const ROOM_ROLES = [
  "Kitchen",
  "Living room",
  "Dining room",
  "Bedroom",
  "Bathroom",
  "Laundry",
  "Home office",
  "Entry",
  "Outdoor living",
  "Whole home",
] as const;

export type RoomObservation = {
  id: string;
  observation_kind: string;
  statement: string;
  basis: string;
  confidence: number;
  source_evidence_id: string | null;
  sourceUrl?: string | null;
};

export type RenovationPathway = {
  id: string;
  pathway_tier: string;
  intent: string;
  scope_summary: string;
  indicative_effort: string;
  is_chosen: boolean;
  answers_observation_ids: string[];
};

export function observationTrust(observation: { confidence: number }) {
  return confidenceLabel(observation.confidence);
}
