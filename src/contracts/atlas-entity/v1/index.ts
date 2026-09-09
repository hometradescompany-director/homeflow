/**
 * External entity registration — pure boundary logic.
 *
 * A consumer product (Home Flow) holds its own identifiers. Atlas never learns
 * what they *mean*: it learns only that some opaque token of some declared type
 * belongs to some Atlas entity identity. Registration is therefore a
 * resolve-or-create keyed by (client_id, external_type, external_id).
 *
 * This file is pure and dependency-free so it can be unit-tested and copied
 * into a consumer for compile-time agreement.
 */

export const EXTERNAL_ENTITY_CONTRACT = "atlas-entity/v1" as const;
export type ExternalEntityContract = typeof EXTERNAL_ENTITY_CONTRACT;

/** Contract versions this Atlas build answers for. Newest first. */
export const SUPPORTED_ENTITY_CONTRACTS = ["atlas-entity/v1"] as const;

/** Atlas entity kinds an external consumer may map onto. Deny-by-default. */
export const REGISTERABLE_ENTITY_KINDS = [
  "property",
  "dwelling",
  "space",
  "asset",
  "project",
] as const;
export type RegisterableEntityKind = (typeof REGISTERABLE_ENTITY_KINDS)[number];

/** Opaque token shape. Deliberately excludes '@', '.', '/' and whitespace. */
export const EXTERNAL_ID_PATTERN = /^[a-z0-9_:-]{8,128}$/;
export const EXTERNAL_TYPE_PATTERN = /^[a-z][a-z0-9_]{2,60}$/;

/**
 * Field names that must never cross the boundary. Presence is refused loudly;
 * a silent strip teaches the caller nothing. Mirrors the knowledge contract.
 */
export const FORBIDDEN_ENTITY_FIELDS = [
  "address", "address_line1", "formatted_address", "street", "suburb", "postcode",
  "place_id", "latitude", "longitude", "lat", "lng", "geo", "coordinates",
  "photo", "photo_url", "image", "images",
  "property_id", "owner_id", "user_id", "customer_id",
  "email", "phone", "name", "full_name", "first_name", "last_name",
] as const;

export class EntityContractError extends Error {
  readonly status: number;
  readonly field: string | undefined;
  readonly privacy: boolean;
  constructor(message: string, status = 400, field?: string, privacy = false) {
    super(message);
    this.name = "EntityContractError";
    this.status = status;
    this.field = field;
    this.privacy = privacy;
  }
}

export interface EntityRegistrationRequest {
  contract: ExternalEntityContract;
  external_type: string;
  external_id: string;
  atlas_entity_kind: RegisterableEntityKind;
  metadata: Record<string, string | number | boolean>;
}

export interface EntityRegistrationResult {
  contract: ExternalEntityContract;
  atlas_entity_kind: string;
  atlas_entity_id: string;
  external_type: string;
  external_id: string;
  created: boolean;
  enabled: boolean;
  registered_at: string;
  note: string;
}

function scanForbidden(scope: Record<string, unknown>, where: string): void {
  for (const forbidden of FORBIDDEN_ENTITY_FIELDS) {
    if (scope[forbidden] !== undefined) {
      throw new EntityContractError(
        `"${forbidden}" must not cross the Atlas boundary${where ? ` (in ${where})` : ""}. ` +
          "Register an opaque external_id only.",
        422,
        forbidden,
        true,
      );
    }
  }
}

/** Validate an untrusted body into a registration request. Privacy enforced here. */
export function parseEntityRegistration(body: unknown): EntityRegistrationRequest {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    throw new EntityContractError("A JSON object body is required", 400);
  }
  const raw = body as Record<string, unknown>;
  const metaRaw = (raw["metadata"] ?? {}) as Record<string, unknown>;
  if (typeof metaRaw !== "object" || metaRaw === null || Array.isArray(metaRaw)) {
    throw new EntityContractError("metadata must be an object", 400, "metadata");
  }

  scanForbidden(raw, "");
  scanForbidden(metaRaw, "metadata");

  const contract = raw["contract"];
  if (typeof contract !== "string" || !contract.trim()) {
    throw new EntityContractError("contract is required", 400, "contract");
  }
  if (!(SUPPORTED_ENTITY_CONTRACTS as readonly string[]).includes(contract)) {
    throw new EntityContractError(
      `Unsupported contract "${contract}". This Atlas serves: ${SUPPORTED_ENTITY_CONTRACTS.join(", ")}`,
      409,
      "contract",
    );
  }

  const externalType = raw["external_type"];
  if (typeof externalType !== "string" || !EXTERNAL_TYPE_PATTERN.test(externalType)) {
    throw new EntityContractError(
      "external_type must be a lowercase slug (a-z, 0-9, _), 3–61 characters",
      400,
      "external_type",
    );
  }

  const externalId = raw["external_id"];
  if (typeof externalId !== "string" || !EXTERNAL_ID_PATTERN.test(externalId)) {
    throw new EntityContractError(
      "external_id must be an opaque pseudonymous token (a-z, 0-9, _ : -, 8–128 chars)",
      422,
      "external_id",
      true,
    );
  }

  const kind = raw["atlas_entity_kind"];
  if (typeof kind !== "string" || !(REGISTERABLE_ENTITY_KINDS as readonly string[]).includes(kind)) {
    throw new EntityContractError(
      `atlas_entity_kind must be one of: ${REGISTERABLE_ENTITY_KINDS.join(", ")}`,
      400,
      "atlas_entity_kind",
    );
  }

  const metadata: Record<string, string | number | boolean> = {};
  const entries = Object.entries(metaRaw);
  if (entries.length > 20) {
    throw new EntityContractError("metadata may carry at most 20 keys", 400, "metadata");
  }
  for (const [key, value] of entries) {
    if (!EXTERNAL_TYPE_PATTERN.test(key)) {
      throw new EntityContractError(`metadata key "${key}" must be a lowercase slug`, 400, "metadata");
    }
    if (typeof value === "string") {
      if (value.length > 200) {
        throw new EntityContractError(`metadata.${key} exceeds 200 characters`, 400, "metadata");
      }
      metadata[key] = value;
    } else if (typeof value === "number" || typeof value === "boolean") {
      metadata[key] = value;
    } else {
      throw new EntityContractError(
        `metadata.${key} must be a string, number or boolean`,
        400,
        "metadata",
      );
    }
  }

  return {
    contract: EXTERNAL_ENTITY_CONTRACT,
    external_type: externalType,
    external_id: externalId,
    atlas_entity_kind: kind as RegisterableEntityKind,
    metadata,
  };
}

export interface ExternalMapRow {
  atlas_entity_kind: string;
  atlas_entity_id: string;
  external_type: string;
  external_id: string;
  enabled: boolean;
  created_at: string;
}

/**
 * An existing mapping is authoritative. A caller that re-registers the same
 * external identity under a *different* Atlas kind is refused, not silently
 * re-pointed: only a human reconciliation may move an identity.
 */
export function resolveExisting(
  row: ExternalMapRow,
  request: EntityRegistrationRequest,
): EntityRegistrationResult {
  if (row.atlas_entity_kind !== request.atlas_entity_kind) {
    throw new EntityContractError(
      `"${request.external_type}:${request.external_id}" is already registered as ` +
        `"${row.atlas_entity_kind}". Re-pointing an identity requires human reconciliation in Atlas.`,
      409,
      "atlas_entity_kind",
    );
  }
  return {
    contract: EXTERNAL_ENTITY_CONTRACT,
    atlas_entity_kind: row.atlas_entity_kind,
    atlas_entity_id: row.atlas_entity_id,
    external_type: row.external_type,
    external_id: row.external_id,
    created: false,
    enabled: row.enabled,
    registered_at: row.created_at,
    note: "Existing mapping returned unchanged. Registration is idempotent.",
  };
}
