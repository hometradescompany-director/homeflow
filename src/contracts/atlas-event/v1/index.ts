/**
 * Consumer event ingestion — pure boundary logic.
 *
 * The consumer owns the event identity. Atlas accepts a stable UUID as the
 * idempotency key and the consumer's own `occurred_at`; HTTP arrival order is
 * never assumed to be occurrence order. A `source_sequence` is accepted only
 * when the consumer already keeps a stable one — it is recorded, never
 * required, and never used for ordering by Atlas.
 */

export const EVENT_INGEST_CONTRACT = "atlas-event/v1" as const;
export type EventIngestContract = typeof EVENT_INGEST_CONTRACT;
export const SUPPORTED_EVENT_CONTRACTS = ["atlas-event/v1"] as const;

export const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/** Event names a consumer may write. Namespaced to the consumer's own domain. */
export const EVENT_NAME_PATTERN = /^[a-z][a-z0-9_]*(\.[a-z0-9_]+){1,4}$/;

export const FORBIDDEN_EVENT_FIELDS = [
  "address", "address_line1", "formatted_address", "street", "suburb", "postcode",
  "place_id", "latitude", "longitude", "lat", "lng", "geo", "coordinates",
  "photo", "photo_url", "image", "images",
  "property_id", "owner_id", "user_id", "customer_id",
  "email", "phone", "name", "full_name", "first_name", "last_name",
] as const;

export class EventContractError extends Error {
  readonly status: number;
  readonly field: string | undefined;
  readonly privacy: boolean;
  constructor(message: string, status = 400, field?: string, privacy = false) {
    super(message);
    this.name = "EventContractError";
    this.status = status;
    this.field = field;
    this.privacy = privacy;
  }
}

export interface EventIngestRequest {
  contract: EventIngestContract;
  event_id: string;
  name: string;
  occurred_at: string;
  subject_ref: string | null;
  atlas_entity_id: string | null;
  source_sequence: number | null;
  payload: Record<string, unknown>;
}

export const SUBJECT_REF_PATTERN = /^[a-z0-9_:-]{8,128}$/;

/** `name` is a reserved envelope key (the event name), so it is only PII inside a payload. */
const ENVELOPE_RESERVED = new Set(["name"]);

function scanForbidden(scope: Record<string, unknown>, where: string): void {
  for (const forbidden of FORBIDDEN_EVENT_FIELDS) {
    if (!where && ENVELOPE_RESERVED.has(forbidden)) continue;
    if (scope[forbidden] !== undefined) {
      throw new EventContractError(
        `"${forbidden}" must not cross the Atlas boundary${where ? ` (in ${where})` : ""}.`,
        422,
        forbidden,
        true,
      );
    }
  }
}

export function parseEventIngest(body: unknown): EventIngestRequest {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    throw new EventContractError("A JSON object body is required", 400);
  }
  const raw = body as Record<string, unknown>;
  const payload = (raw["payload"] ?? {}) as Record<string, unknown>;
  if (typeof payload !== "object" || payload === null || Array.isArray(payload)) {
    throw new EventContractError("payload must be an object", 400, "payload");
  }

  scanForbidden(raw, "");
  scanForbidden(payload, "payload");

  const contract = raw["contract"];
  if (typeof contract !== "string" || !contract.trim()) {
    throw new EventContractError("contract is required", 400, "contract");
  }
  if (!(SUPPORTED_EVENT_CONTRACTS as readonly string[]).includes(contract)) {
    throw new EventContractError(
      `Unsupported contract "${contract}". This Atlas serves: ${SUPPORTED_EVENT_CONTRACTS.join(", ")}`,
      409,
      "contract",
    );
  }

  const eventId = raw["event_id"];
  if (typeof eventId !== "string" || !UUID_PATTERN.test(eventId)) {
    throw new EventContractError(
      "event_id must be a stable UUID minted by the consumer",
      400,
      "event_id",
    );
  }

  const name = raw["name"];
  if (typeof name !== "string" || !EVENT_NAME_PATTERN.test(name) || name.length > 120) {
    throw new EventContractError(
      "name must be a dotted lowercase event name, e.g. \"homeflow.property.observed\"",
      400,
      "name",
    );
  }

  const occurredRaw = raw["occurred_at"];
  if (typeof occurredRaw !== "string" || Number.isNaN(Date.parse(occurredRaw))) {
    throw new EventContractError(
      "occurred_at must be an ISO-8601 timestamp from the consumer's own clock",
      400,
      "occurred_at",
    );
  }
  const occurredAt = new Date(occurredRaw).toISOString();

  const subjectRawValue = raw["subject_ref"];
  let subjectRef: string | null = null;
  if (subjectRawValue !== undefined && subjectRawValue !== null && subjectRawValue !== "") {
    if (typeof subjectRawValue !== "string" || !SUBJECT_REF_PATTERN.test(subjectRawValue)) {
      throw new EventContractError(
        "subject_ref must be an opaque pseudonymous token (a-z, 0-9, _ : -, 8–128 chars)",
        422,
        "subject_ref",
        true,
      );
    }
    subjectRef = subjectRawValue;
  }

  const atlasIdRaw = raw["atlas_entity_id"];
  let atlasEntityId: string | null = null;
  if (atlasIdRaw !== undefined && atlasIdRaw !== null && atlasIdRaw !== "") {
    if (typeof atlasIdRaw !== "string" || !UUID_PATTERN.test(atlasIdRaw)) {
      throw new EventContractError(
        "atlas_entity_id must be an Atlas entity identity returned by /v1/entities",
        400,
        "atlas_entity_id",
      );
    }
    atlasEntityId = atlasIdRaw;
  }

  const seqRaw = raw["source_sequence"];
  let sourceSequence: number | null = null;
  if (seqRaw !== undefined && seqRaw !== null) {
    const n = Number(seqRaw);
    if (!Number.isInteger(n) || n < 0) {
      throw new EventContractError(
        "source_sequence, when sent, must be a non-negative integer the consumer already maintains",
        400,
        "source_sequence",
      );
    }
    sourceSequence = n;
  }

  return {
    contract: EVENT_INGEST_CONTRACT,
    event_id: eventId,
    name,
    occurred_at: occurredAt,
    subject_ref: subjectRef,
    atlas_entity_id: atlasEntityId,
    source_sequence: sourceSequence,
    payload,
  };
}

/** Idempotency key. Scoped per client so two consumers cannot collide. */
export function eventDedupKey(clientSlug: string, eventId: string): string {
  return `gateway.event:${clientSlug}:${eventId.toLowerCase()}`;
}
