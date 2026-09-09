/**
 * Source-specific handling. Server-only.
 *
 * Each handler translates a verified vendor event into Home Flow's own
 * vocabulary and nothing more. A vendor may add to a property's timeline or
 * to what is known about a material's supply, but it never rewrites what a
 * customer authored. Where an event has no owner here yet, the receipt is kept
 * and marked `unmapped` — a visible gap rather than a silent discard.
 */
import type { SupabaseClient } from "@supabase/supabase-js";

import { deliverPendingOutbound } from "../integration/outbound.server";
import type { WebhookEvent } from "./payloads";

export type HandlingOutcome = {
  state: "applied" | "unmapped" | "refused";
  detail: string;
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** A reference is only usable as a property id when it actually is one. */
function propertyIdFrom(event: WebhookEvent): string | null {
  return event.reference && UUID.test(event.reference) ? event.reference : null;
}

async function handleRender(client: SupabaseClient, event: WebhookEvent): Promise<HandlingOutcome> {
  const propertyId = propertyIdFrom(event);
  if (!propertyId) {
    return { state: "unmapped", detail: "reference is not a property id" };
  }

  if (event.event === "render.failed") {
    const { error } = await client.from("property_events").insert({
      property_id: propertyId,
      event_name: "render.failed",
      source: "ai_render",
      occurred_at: event.occurredAt,
      payload: { reason: event.data["reason"], event_id: event.eventId },
      provenance: { boundary: "webhook", source: event.source },
    });
    if (error) throw new Error(error.message);
    return { state: "applied", detail: "recorded a failed render on the property timeline" };
  }

  const { data: evidence, error: evidenceError } = await client
    .from("property_evidence")
    .insert({
      property_id: propertyId,
      source: "ai_render",
      external_url: event.data["image_url"] as string,
      media_type: "image",
      captured_at: event.occurredAt,
      metadata: {
        room: event.data["room"] ?? null,
        prompt_version: event.data["prompt_version"] ?? null,
      },
      provenance: { boundary: "webhook", source: event.source, event_id: event.eventId },
      confidence: 0.6,
    })
    .select("id")
    .single();
  if (evidenceError) throw new Error(evidenceError.message);

  const { error: eventError } = await client.from("property_events").insert({
    property_id: propertyId,
    subject_entity_type: "property_evidence",
    subject_entity_id: evidence.id,
    event_name: "render.completed",
    source: "ai_render",
    occurred_at: event.occurredAt,
    payload: { event_id: event.eventId, room: event.data["room"] ?? null },
    provenance: { boundary: "webhook", source: event.source },
  });
  if (eventError) throw new Error(eventError.message);

  return { state: "applied", detail: `render attached as evidence ${evidence.id}` };
}

async function handleSupplier(client: SupabaseClient, event: WebhookEvent): Promise<HandlingOutcome> {
  const sku = event.data["sku"] as string;
  const { data: identity, error: lookupError } = await client
    .from("material_identities")
    .select("id")
    .eq("sku", sku)
    .maybeSingle();
  if (lookupError) throw new Error(lookupError.message);
  if (!identity) {
    return { state: "unmapped", detail: `no material identity carries sku ${sku}` };
  }

  const { error } = await client.from("material_sources").insert({
    material_identity_id: identity.id,
    kind: "supplier_api",
    source_reference: (event.data["supplier"] as string | undefined) ?? event.source,
    observed_at: event.occurredAt,
    payload: { ...event.data, event: event.event },
    provenance: { boundary: "webhook", source: event.source, event_id: event.eventId },
    confidence: 0.8,
  });
  if (error) throw new Error(error.message);

  return { state: "applied", detail: `supply observation recorded for ${sku}` };
}

async function handleScheduler(client: SupabaseClient, event: WebhookEvent): Promise<HandlingOutcome> {
  if (event.event === "scheduler.heartbeat") {
    return { state: "applied", detail: "heartbeat acknowledged" };
  }

  const limit = (event.data["limit"] as number | undefined) ?? 25;
  const result = await deliverPendingOutbound(client, limit);
  return {
    state: "applied",
    detail: `delivery pass attempted ${result.attempted}, accepted ${result.accepted}, deferred ${result.deferred}`,
  };
}

/** Route one verified event to its owner. Throwing here means "retry me". */
export async function applyWebhookEvent(
  client: SupabaseClient,
  event: WebhookEvent,
): Promise<HandlingOutcome> {
  switch (event.source) {
    case "render":
      return handleRender(client, event);
    case "supplier":
      return handleSupplier(client, event);
    case "scheduler":
      return handleScheduler(client, event);
    default:
      return { state: "unmapped", detail: "no handler owns this source" };
  }
}
