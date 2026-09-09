/**
 * Privacy-safe subject references. Server-only.
 *
 * Atlas needs a stable handle for a property, room or observation so it can
 * reconcile the same subject over time. It does not need — and must never
 * receive — the address, the owner, a storage path or a raw local id that
 * could be replayed against Home Flow's own API.
 *
 * The reference is an HMAC of the entity type and local id under a secret
 * only Home Flow holds. It is stable (same input, same ref forever) and
 * one-way (Atlas cannot recover the id or the address from it).
 */
import { createHmac } from "crypto";

import { ATLAS_ORIGIN } from "./contracts";

function secret(): string {
  const value = process.env["HOMEFLOW_SUBJECT_HMAC_SECRET"];
  if (!value) {
    throw new Error(
      "HOMEFLOW_SUBJECT_HMAC_SECRET is not set; refusing to send unmasked references to Atlas",
    );
  }
  return value;
}

/** `hf_<entity type>_<32 hex>` — readable enough to debug, reveals nothing. */
export function subjectRef(entityType: string, entityId: string): string {
  const digest = createHmac("sha256", secret())
    .update(`${ATLAS_ORIGIN}:${entityType}:${entityId}`)
    .digest("hex")
    .slice(0, 32);
  return `hf_${entityType}_${digest}`;
}

export function optionalSubjectRef(entityType: string, entityId: string | null | undefined): string | null {
  return entityId ? subjectRef(entityType, entityId) : null;
}

/**
 * Keys that must never cross the boundary, whatever nests them. Home Flow
 * payloads are written for Home Flow's own timeline first, so the outbound
 * scrub is the last line rather than the only one.
 */
const FORBIDDEN_KEYS = new Set([
  "address",
  "formatted_address",
  "formattedaddress",
  "place_id",
  "placeid",
  "latitude",
  "longitude",
  "lat",
  "lng",
  "owner_id",
  "ownerid",
  "guest_token",
  "guesttoken",
  "share_token",
  "sharetoken",
  "actor_id",
  "actorid",
  "user_id",
  "userid",
  "email",
  "phone",
  "storage_path",
  "storagepath",
  "url",
  "signedurl",
  "signed_url",
  "dataurl",
  "data_url",
  "notes",
]);

/** Ids we can still send, as references rather than raw values. */
const REF_KEYS: Record<string, string> = {
  source_evidence_id: "property_evidence",
  anchor_evidence_id: "property_evidence",
  evidence_id: "property_evidence",
  twin_element_id: "twin_element",
  pathway_id: "renovation_pathway",
  property_id: "property",
};

/**
 * Strip and mask a payload for Atlas. Unknown keys pass through, so this is
 * a scrub rather than an allow-list; identifying keys are dropped, id keys
 * become references, and nested objects and arrays are walked.
 */
export function scrubForAtlas(value: unknown, depth = 0): unknown {
  if (depth > 6) return null;
  if (Array.isArray(value)) return value.map((item) => scrubForAtlas(item, depth + 1));
  if (value === null || typeof value !== "object") return value;

  const out: Record<string, unknown> = {};
  for (const [key, raw] of Object.entries(value as Record<string, unknown>)) {
    const lower = key.toLowerCase();
    const refType = REF_KEYS[lower];
    if (refType) {
      out[`${lower.replace(/_id$/, "")}_ref`] = typeof raw === "string" ? subjectRef(refType, raw) : null;
      continue;
    }
    if (FORBIDDEN_KEYS.has(lower)) continue;
    out[key] = scrubForAtlas(raw, depth + 1);
  }
  return out;
}