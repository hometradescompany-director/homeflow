/**
 * The runtime contract guard. Pure, client-safe, no I/O.
 *
 * Every request bound for Atlas passes through here *before* anything
 * irreversible happens — before a network call, and before a database write
 * that would queue the request for one. The guard answers with problems rather
 * than throwing, because Home Flow's own record is already safe: refusing to
 * send costs the homeowner nothing, and a half-sent packet costs trust.
 *
 * Two independent rules are applied:
 *   1. the vendored contract's own shape rules (patterns, required fields);
 *   2. Home Flow's stricter privacy rule — nothing that reads like a place, a
 *      person or a file, at any depth, whatever key carries it.
 */
import type { EntityRegistrationRequest } from "@/contracts/atlas-entity/v1";
import type { EventIngestRequest } from "@/contracts/atlas-event/v1";

import {
  FORBIDDEN_WIRE_FIELDS,
  entityRequestProblems,
  eventEnvelopeProblems,
} from "./adapters";

/** Shapes that must never survive the scrub, whatever key carries them. */
export const IDENTITY_PATTERNS: { name: string; pattern: RegExp }[] = [
  { name: "raw uuid", pattern: /\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/i },
  { name: "email address", pattern: /[\w.+-]+@[\w-]+\.[\w.-]+/ },
  { name: "url", pattern: /https?:\/\//i },
  { name: "storage path", pattern: /[\w-]+\/[\w-]+\.(?:jpe?g|png|webp|heic|pdf)/i },
  { name: "data url", pattern: /data:[a-z]+\/[a-z0-9.+-]+;base64/i },
  {
    name: "street address",
    pattern:
      /\b\d+\s+[A-Z][a-z]+\s+(?:Street|St|Road|Rd|Avenue|Ave|Drive|Dr|Lane|Ln|Court|Ct|Place|Pl|Parade|Pde|Terrace|Tce|Crescent|Cres|Highway|Hwy)\b/i,
  },
  { name: "phone number", pattern: /(?:\+61|\b0)[\s-]?\d(?:[\s-]?\d){7,9}\b/ },
];

/** A latitude/longitude pair reads as an ordinary number, so check by value. */
export function looksLikeCoordinate(value: number): boolean {
  return !Number.isInteger(value) && Math.abs(value) > 1 && Math.abs(value) <= 180;
}

/**
 * Walk any structure for identity, by field name and by value shape.
 *
 * Atlas refuses its forbidden names at the top of a payload; Home Flow refuses
 * them at any depth, because nesting does not make a phone number safe.
 */
export function forbiddenFieldProblems(value: unknown, path = "", depth = 0): string[] {
  const problems: string[] = [];
  if (depth > 8) return problems;

  if (typeof value === "number") {
    if (looksLikeCoordinate(value)) problems.push(`${path} looks like a coordinate`);
    return problems;
  }
  if (typeof value === "string") {
    for (const { name, pattern } of IDENTITY_PATTERNS) {
      if (pattern.test(value)) problems.push(`${path} contains a ${name}`);
    }
    return problems;
  }
  if (Array.isArray(value)) {
    value.forEach((item, index) =>
      problems.push(...forbiddenFieldProblems(item, `${path}[${index}]`, depth + 1)),
    );
    return problems;
  }
  if (value && typeof value === "object") {
    for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
      if (FORBIDDEN_WIRE_FIELDS.includes(key.toLowerCase())) {
        problems.push(`${path ? `${path}.` : ""}${key} is a field Atlas refuses`);
        continue;
      }
      problems.push(...forbiddenFieldProblems(entry, path ? `${path}.${key}` : key, depth + 1));
    }
  }
  return problems;
}

export type GuardResult = { ok: true } | { ok: false; problems: string[] };

/** Why a request was refused, in the vocabulary the walkthrough reports. */
export type GuardReason = "schema_mismatch" | "privacy";

export function classifyGuardProblems(problems: string[]): GuardReason {
  return problems.some((problem) => /contains a|looks like|Atlas refuses/.test(problem))
    ? "privacy"
    : "schema_mismatch";
}

/** atlas-event/v1 — shape rules, masked subject rule, then the payload walk. */
export function guardEventRequest(event: EventIngestRequest): GuardResult {
  const problems: string[] = [...eventEnvelopeProblems(event)];
  // Home Flow's own extra rule: every subject leaves masked, or not at all.
  if (!event.subject_ref?.startsWith("hf_")) problems.push("subject_ref is not a masked reference");
  problems.push(...forbiddenFieldProblems(event.payload ?? {}, "payload"));
  return problems.length === 0 ? { ok: true } : { ok: false, problems };
}

/** atlas-entity/v1 — the same treatment for a registration body. */
export function guardEntityRequest(entity: EntityRegistrationRequest): GuardResult {
  const problems: string[] = [...entityRequestProblems(entity)];
  if (!entity.external_id?.startsWith("hf_")) {
    problems.push("external_id is not a masked reference");
  }
  problems.push(...forbiddenFieldProblems(entity.metadata ?? {}, "metadata"));
  return problems.length === 0 ? { ok: true } : { ok: false, problems };
}

/**
 * The pre-flight check, run on raw local material before a request is built
 * and before any row is written. Cheap, and it is the only gate that stands
 * between an identifying attribute and a queued row.
 */
export function guardDraft(
  what: "entity" | "event",
  draft: Record<string, unknown>,
): GuardResult {
  const problems = forbiddenFieldProblems(draft, what === "entity" ? "attributes" : "payload");
  return problems.length === 0 ? { ok: true } : { ok: false, problems };
}
