/**
 * Outcome feedback to Atlas. Server-only.
 *
 * Guidance that is never measured is just opinion. When a homeowner reacts to
 * guidance Atlas supplied, that reaction travels back on the event contract,
 * carrying the guidance id and the knowledge version it came from — so Atlas
 * can tell which guidance is earning its place.
 *
 * The reaction is recorded in Home Flow's own event log first, exactly like
 * every other state change, and delivery rides the same outbox.
 */
import type { SupabaseClient } from "@supabase/supabase-js";

import { CONFIDENCE, ENTITY_TYPES, provenance } from "../heartbeat4";

import { ATLAS_OUTCOME_EVENT, type AtlasOutcomeVerdict } from "./contracts";
import { enqueue } from "./outbox.server";

export type OutcomeInput = {
  propertyId: string;
  twinElementId: string | null;
  domain: string;
  guidanceId: string;
  knowledgeVersion: string;
  verdict: AtlasOutcomeVerdict;
  note?: string | null;
  actorId?: string | null;
};

export async function reportOutcome(client: SupabaseClient, input: OutcomeInput) {
  const payload = {
    domain: input.domain,
    guidance_id: input.guidanceId,
    knowledge_version: input.knowledgeVersion,
    verdict: input.verdict,
    // A free-text note is the homeowner's words, so it stays local.
    has_note: Boolean(input.note && input.note.trim()),
  };

  const event = await client
    .from("property_events")
    .insert({
      property_id: input.propertyId,
      subject_entity_type: ENTITY_TYPES.twinElement,
      subject_entity_id: input.twinElementId,
      event_name: ATLAS_OUTCOME_EVENT,
      payload: { ...payload, note: input.note ?? null },
      actor_id: input.actorId ?? null,
      confidence: CONFIDENCE.corrected,
      provenance: provenance("client.outcome_reported", { note: input.verdict }),
    })
    .select("id, occurred_at")
    .maybeSingle();
  if (event.error) throw new Error(`Could not record that feedback: ${event.error.message}`);

  const row = event.data as { id: string; occurred_at: string } | null;
  if (row) {
    await enqueue(client, [
      {
        eventId: row.id,
        propertyId: input.propertyId,
        subjectEntityType: ENTITY_TYPES.twinElement,
        subjectEntityId: input.twinElementId,
        eventName: ATLAS_OUTCOME_EVENT,
        payload,
        occurredAt: row.occurred_at ?? new Date().toISOString(),
        confidence: CONFIDENCE.corrected,
      },
    ]);
  }

  return { recorded: true, verdict: input.verdict };
}