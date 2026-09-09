/**
 * The public demo walk. Server-only.
 *
 * A guest property is a real property row from step one: nothing is staged in
 * a session store and nothing needs migrating when the owner signs up. The
 * guest holds an unguessable `guest_token`; every write proves it before it
 * touches the row. Signed-in owners keep using the authenticated path.
 */
import { randomUUID } from "crypto";

import { supabaseAdmin } from "@/integrations/supabase/client.server";

import { CONFIDENCE, ENTITY_TYPES, EVENTS, provenance } from "./heartbeat4";
import { createAtlasBridge } from "./heartbeat4-bridge.server";
import { reportOutcome } from "./atlas/outcomes.server";
import { attachClientPhoto, registerProperty } from "./homeflow.server";
import { readEvidenceMeta } from "./photo-anchor";
import { derivePathwayScope, identifyRoom, choosePathway, renderPathway } from "./room-intel.server";

const EVIDENCE_BUCKET = "property-evidence";

export type GuestProperty = {
  id: string;
  formatted_address: string;
  display_name: string | null;
  share_token: string | null;
};

/** Step one: a real property, geocoded, with street and aerial evidence. */
export async function startWalk(address: string) {
  const guestToken = randomUUID();
  const registered = await registerProperty(supabaseAdmin, null, address, guestToken);
  const hero = await heroFrame(registered.propertyId);
  return {
    guestToken,
    propertyId: registered.propertyId,
    formattedAddress: registered.formattedAddress,
    heroUrl: hero?.url ?? null,
  };
}

/** Nothing is written to a guest property without the token that created it. */
export async function requireGuestProperty(guestToken: string, propertyId: string): Promise<GuestProperty> {
  const { data, error } = await supabaseAdmin
    .from("properties")
    .select("id, formatted_address, display_name, share_token, guest_token, owner_id")
    .eq("id", propertyId)
    .maybeSingle();
  if (error) throw new Error(`Could not read that walkthrough: ${error.message}`);
  if (!data || data.guest_token !== guestToken) throw new Error("That walkthrough could not be found");
  return {
    id: data.id,
    formatted_address: data.formatted_address,
    display_name: data.display_name,
    share_token: data.share_token,
  };
}

async function signed(bucket: string | null, path: string | null) {
  if (!path) return null;
  const { data } = await supabaseAdmin.storage
    .from(bucket ?? EVIDENCE_BUCKET)
    .createSignedUrl(path, 60 * 60);
  return data?.signedUrl ?? null;
}

/** The frame we lead with: the pathway render, else the owner's photo, else the street. */
export async function heroFrame(propertyId: string) {
  const { data } = await supabaseAdmin
    .from("property_evidence")
    .select("id, source, storage_bucket, storage_path, metadata, captured_at, created_at, confidence")
    .eq("property_id", propertyId)
    .order("created_at", { ascending: false });

  const rows = data ?? [];
  const pick =
    rows.find((r) => r.source === "ai_render") ??
    rows.find((r) => r.source === "client_upload") ??
    rows.find((r) => r.source === "street_view") ??
    null;
  if (!pick) return null;
  return {
    id: pick.id,
    source: pick.source as string,
    confidence: pick.confidence as number,
    url: await signed(pick.storage_bucket, pick.storage_path),
  };
}

export async function attachGuestPhoto(
  guestToken: string,
  input: {
    propertyId: string;
    dataUrl: string;
    mediaType: string;
    notes?: string | null;
    privacy?: { masked: boolean; masks: number; modes: string[] } | null;
  },
) {
  await requireGuestProperty(guestToken, input.propertyId);
  return attachClientPhoto(supabaseAdmin, null, input);
}

export async function identifyGuestRoom(
  guestToken: string,
  input: { propertyId: string; roomLabel: string; roomRole: string | null },
) {
  await requireGuestProperty(guestToken, input.propertyId);
  return identifyRoom(supabaseAdmin, { userId: null }, input);
}

export async function chooseGuestPathway(
  guestToken: string,
  input: { propertyId: string; pathwayId: string; render: boolean },
) {
  await requireGuestProperty(guestToken, input.propertyId);
  const chosen = await choosePathway(supabaseAdmin, { userId: null }, input.pathwayId);
  // One render per walk, and only for the pathway the owner picked.
  const render = input.render
    ? await renderPathway(supabaseAdmin, { userId: null }, { propertyId: input.propertyId, pathwayId: input.pathwayId })
        .catch((error: unknown) => ({ error: error instanceof Error ? error.message : "Render unavailable" }))
    : null;
  const scope = await derivePathwayScope(supabaseAdmin, input.propertyId);
  return { chosen, render, scope };
}

export async function guestScope(guestToken: string, propertyId: string) {
  await requireGuestProperty(guestToken, propertyId);
  return derivePathwayScope(supabaseAdmin, propertyId);
}

/** Sharing is a token on the property plus an event. No second table. */
export async function shareWalk(guestToken: string, propertyId: string) {
  const property = await requireGuestProperty(guestToken, propertyId);
  if (property.share_token) return { token: property.share_token };

  const token = randomUUID().replace(/-/g, "");
  const { error } = await supabaseAdmin
    .from("properties")
    .update({
      share_token: token,
      provenance: provenance("client.property_shared"),
      atlas_sync_status: "pending",
    })
    .eq("id", propertyId);
  if (error) throw new Error(`Could not create that link: ${error.message}`);

  await createAtlasBridge(supabaseAdmin).record({
    entityType: ENTITY_TYPES.property,
    entityId: propertyId,
    propertyId,
    eventName: EVENTS.propertyShared,
    payload: { shared: true },
    actorId: null,
    confidence: CONFIDENCE.corrected,
  });

  return { token };
}

/**
 * The public read. Only these fields ever leave the server, and the frame
 * URLs are minted per request so a shared link never carries a stale one.
 */
export async function loadSharedWalk(token: string) {
  const property = await supabaseAdmin
    .from("properties")
    .select("id, display_name, formatted_address, created_at")
    .eq("share_token", token)
    .maybeSingle();
  if (property.error) throw new Error(`Could not open that link: ${property.error.message}`);
  if (!property.data) return null;

  const propertyId = property.data.id;
  const [observations, pathway, evidence] = await Promise.all([
    supabaseAdmin
      .from("room_observations")
      .select("id, observation_kind, statement, basis, confidence, source_evidence_id, twin_element_id")
      .eq("property_id", propertyId)
      .order("created_at"),
    supabaseAdmin
      .from("renovation_pathways")
      .select("id, pathway_tier, intent, scope_summary, indicative_effort, twin_element_id, confidence")
      .eq("property_id", propertyId)
      .eq("is_chosen", true)
      .maybeSingle(),
    supabaseAdmin
      .from("property_evidence")
      .select("id, source, storage_bucket, storage_path, metadata, captured_at, created_at, confidence")
      .eq("property_id", propertyId)
      .order("created_at", { ascending: false }),
  ]);

  const rows = evidence.data ?? [];
  const heroRow =
    rows.find((r) => r.source === "ai_render") ??
    rows.find((r) => r.source === "client_upload") ??
    rows.find((r) => r.source === "street_view") ??
    null;

  const elementId = pathway.data?.twin_element_id ?? observations.data?.[0]?.twin_element_id ?? null;
  const room = elementId
    ? await supabaseAdmin.from("twin_elements").select("id, label, attributes").eq("id", elementId).maybeSingle()
    : null;

  const sourceIds = new Set(
    (observations.data ?? []).map((row) => row.source_evidence_id).filter(Boolean) as string[],
  );
  const sourceUrls: Record<string, string | null> = {};
  for (const row of rows) {
    if (!sourceIds.has(row.id)) continue;
    sourceUrls[row.id] = await signed(row.storage_bucket, row.storage_path);
  }

  const scope = await derivePathwayScope(supabaseAdmin, propertyId);

  return {
    property: {
      displayName: property.data.display_name,
      formattedAddress: property.data.formatted_address,
      sharedAt: property.data.created_at,
    },
    room: room?.data
      ? {
          label: room.data.label as string | null,
          roomType: ((room.data.attributes as Record<string, unknown> | null)?.["room_type"] ?? null) as
            | string
            | null,
        }
      : null,
    hero: heroRow
      ? {
          url: await signed(heroRow.storage_bucket, heroRow.storage_path),
          source: heroRow.source as string,
          tier: readEvidenceMeta(heroRow.metadata).pathwayTier,
        }
      : null,
    observations: (observations.data ?? []).map((row) => ({
      id: row.id,
      observation_kind: row.observation_kind,
      statement: row.statement,
      basis: row.basis,
      confidence: row.confidence,
      source_evidence_id: row.source_evidence_id,
      sourceUrl: row.source_evidence_id ? sourceUrls[row.source_evidence_id] ?? null : null,
    })),
    pathway: pathway.data ?? null,
    trades: scope?.trades ?? [],
  };
}

/** A guest who signs in keeps the property they just walked through. */
export async function claimWalk(userId: string, guestToken: string, propertyId: string) {
  const { data, error } = await supabaseAdmin
    .from("properties")
    .update({ owner_id: userId, guest_token: null })
    .eq("id", propertyId)
    .eq("guest_token", guestToken)
    .is("owner_id", null)
    .select("id")
    .maybeSingle();
  if (error) throw new Error(`Could not save that walkthrough: ${error.message}`);
  return { claimed: Boolean(data), propertyId };
}

/**
 * The homeowner's verdict on guidance Atlas supplied. Recorded on this
 * property's own timeline, then sent back so Atlas can learn which guidance
 * is worth keeping.
 */
export async function rateGuestGuidance(
  guestToken: string,
  input: {
    propertyId: string;
    twinElementId: string | null;
    domain: string;
    guidanceId: string;
    knowledgeVersion: string;
    verdict: "helped" | "not_relevant" | "wrong";
    note?: string | null;
  },
) {
  await requireGuestProperty(guestToken, input.propertyId);
  return reportOutcome(supabaseAdmin, { ...input, note: input.note ?? null, actorId: null });
}
