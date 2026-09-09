/**
 * Vendor webhook payload contracts. Pure, no I/O, safe to import anywhere.
 *
 * Three callers, three vocabularies. Each event name is declared with the
 * shape it must carry, so an unknown event is refused by name rather than
 * silently accepted with an empty body. Every event carries its own
 * `event_id`: that identifier — not the bytes, not the timestamp — is what
 * makes a redelivery recognisable.
 */
import { z } from "zod";

export const WEBHOOK_SOURCES = ["render", "supplier", "scheduler"] as const;
export type WebhookSource = (typeof WEBHOOK_SOURCES)[number];

/** Bodies above this are refused before parsing. */
export const MAX_WEBHOOK_BODY_BYTES = 64 * 1024;

export function isWebhookSource(value: string): value is WebhookSource {
  return (WEBHOOK_SOURCES as readonly string[]).includes(value);
}

const isoDateTime = z
  .string()
  .min(4)
  .max(40)
  .refine((value) => !Number.isNaN(Date.parse(value)), "occurred_at must be ISO-8601");

/** Common to every source: identity, time, and an optional local reference. */
const BaseEnvelope = z.object({
  event_id: z
    .string()
    .min(8, "event_id must be at least 8 characters")
    .max(200)
    .regex(/^[A-Za-z0-9._:-]+$/, "event_id may only contain letters, digits, . _ : and -"),
  event: z
    .string()
    .min(3)
    .max(120)
    .regex(/^[a-z0-9]+(?:[._][a-z0-9]+)*$/, "event must be a dotted lowercase name"),
  occurred_at: isoDateTime,
  reference: z.string().min(1).max(200).optional(),
  correlation_id: z.string().min(1).max(200).optional(),
});

const httpsUrl = z
  .string()
  .max(2048)
  .refine((value) => /^https:\/\//.test(value), "must be an https URL");

/** Per-source event vocabularies. Unlisted names are refused. */
const RENDER_EVENTS = {
  "render.completed": z.object({
    image_url: httpsUrl,
    room: z.string().min(1).max(80).optional(),
    prompt_version: z.string().min(1).max(40).optional(),
  }),
  "render.failed": z.object({
    reason: z.string().min(1).max(400),
  }),
} as const;

const SUPPLIER_EVENTS = {
  "supplier.price.updated": z.object({
    sku: z.string().min(1).max(120),
    price: z.number().finite().nonnegative(),
    currency: z.string().length(3),
    available: z.boolean().optional(),
    supplier: z.string().min(1).max(120).optional(),
  }),
  "supplier.stock.changed": z.object({
    sku: z.string().min(1).max(120),
    available: z.boolean(),
    lead_time_days: z.number().int().min(0).max(3650).optional(),
  }),
} as const;

const SCHEDULER_EVENTS = {
  "scheduler.drain.requested": z.object({
    limit: z.number().int().min(1).max(100).optional(),
  }),
  "scheduler.heartbeat": z.object({}).passthrough(),
} as const;

const EVENTS_BY_SOURCE: Record<WebhookSource, Record<string, z.ZodTypeAny>> = {
  render: RENDER_EVENTS,
  supplier: SUPPLIER_EVENTS,
  scheduler: SCHEDULER_EVENTS,
};

/** The event names a caller is allowed to send, for the GET contract. */
export function eventNamesFor(source: WebhookSource): string[] {
  return Object.keys(EVENTS_BY_SOURCE[source]).sort();
}

export type WebhookEvent = {
  source: WebhookSource;
  eventId: string;
  event: string;
  occurredAt: string;
  reference?: string;
  correlationId?: string;
  data: Record<string, unknown>;
};

export type WebhookParseResult =
  | { ok: true; event: WebhookEvent }
  | { ok: false; reason: "invalid_envelope" | "unknown_event" | "invalid_data"; problems: string[] };

/**
 * Validate one delivery against its source's vocabulary.
 *
 * The failure reason distinguishes a malformed envelope from a well-formed
 * envelope naming an event this source does not send — the first is the
 * caller's bug, the second is a contract disagreement worth reading.
 */
export function parseWebhookDelivery(source: WebhookSource, input: unknown): WebhookParseResult {
  const envelope = BaseEnvelope.safeParse(input);
  if (!envelope.success) {
    return {
      ok: false,
      reason: "invalid_envelope",
      problems: envelope.error.issues.map((issue) => `${issue.path.join(".") || "body"}: ${issue.message}`),
    };
  }

  const schema = EVENTS_BY_SOURCE[source][envelope.data.event];
  if (!schema) {
    return {
      ok: false,
      reason: "unknown_event",
      problems: [`${source} does not send "${envelope.data.event}"`],
    };
  }

  const rawData = (input as { data?: unknown }).data ?? {};
  const data = schema.safeParse(rawData);
  if (!data.success) {
    return {
      ok: false,
      reason: "invalid_data",
      problems: data.error.issues.map((issue) => `data.${issue.path.join(".") || "?"}: ${issue.message}`),
    };
  }

  return {
    ok: true,
    event: {
      source,
      eventId: envelope.data.event_id,
      event: envelope.data.event,
      occurredAt: new Date(envelope.data.occurred_at).toISOString(),
      ...(envelope.data.reference ? { reference: envelope.data.reference } : {}),
      ...(envelope.data.correlation_id ? { correlationId: envelope.data.correlation_id } : {}),
      data: data.data as Record<string, unknown>,
    },
  };
}
