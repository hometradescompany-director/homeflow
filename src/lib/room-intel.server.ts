/**
 * Room intelligence. Server-only.
 *
 * A room is identified once, read once, and answered with three ways
 * forward. Observations are statements with a basis and a confidence, keyed
 * to the room element and the exact frame they were read from — never
 * free-floating facts. Pathways sit on the same room. Builder scope is
 * derived from the chosen pathway plus the existing material schedule, so
 * there is no third store.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";

import { CONFIDENCE, ENTITY_TYPES, EVENTS, envelope, provenance } from "./heartbeat4";
import { createAtlasBridge } from "./heartbeat4-bridge.server";
import { guidancePromptLines, spatialHarmonyGuidance } from "./atlas/knowledge.server";
import { atlasLog } from "./atlas/log.server";
import { ensureAtlasEntitySafely } from "./atlas/registry.server";
import { generateImage, generateJson, toDataUrl } from "./image-gateway.server";
import { anchorPromptLines, readEvidenceMeta } from "./photo-anchor";
import { materialSchedule } from "./homeflow.server";
import {
  OBSERVATION_KIND_IDS,
  PATHWAY_TIERS,
  PATHWAY_TIER_IDS,
  pathwayTierOf,
  type PathwayTier,
} from "./room-intel";

const EVIDENCE_BUCKET = "property-evidence";

type Client = SupabaseClient;
export type Actor = { userId: string | null };

function fail(context: string, error: { message: string } | null) {
  if (error) throw new Error(`${context}: ${error.message}`);
}

const readingSchema = z.object({
  room_type: z.string().trim().min(2).max(60),
  observations: z
    .array(
      z.object({
        kind: z.enum(OBSERVATION_KIND_IDS),
        statement: z.string().trim().min(8).max(240),
        basis: z.string().trim().min(8).max(240),
      }),
    )
    .min(2)
    .max(6),
  pathways: z
    .array(
      z.object({
        tier: z.enum(PATHWAY_TIER_IDS),
        intent: z.string().trim().min(8).max(160),
        scope_summary: z.string().trim().min(12).max(600),
        indicative_effort: z.string().trim().min(3).max(120),
      }),
    )
    .min(1)
    .max(3),
});

/** The strongest frame we hold for this property: the owner's photo, else the street. */
export async function loadAnchorFrame(client: Client, propertyId: string) {
  const [uploads, streetView] = await Promise.all([
    client
      .from("property_evidence")
      .select("id, storage_bucket, storage_path, media_type, notes, metadata, captured_at, created_at")
      .eq("property_id", propertyId)
      .eq("source", "client_upload")
      .order("created_at", { ascending: false })
      .limit(1),
    client
      .from("property_evidence")
      .select("id, storage_bucket, storage_path, media_type, notes, metadata, captured_at, created_at")
      .eq("property_id", propertyId)
      .eq("source", "street_view")
      .order("created_at", { ascending: false })
      .limit(1),
  ]);

  const row = uploads.data?.[0] ?? streetView.data?.[0] ?? null;
  const source: "client_upload" | "street_view" | "none" = uploads.data?.[0]
    ? "client_upload"
    : streetView.data?.[0]
      ? "street_view"
      : "none";
  if (!row?.storage_path) return { row: null, source, dataUrl: null as string | null };

  const download = await client.storage
    .from(row.storage_bucket ?? EVIDENCE_BUCKET)
    .download(row.storage_path);
  const dataUrl = download.data
    ? toDataUrl(new Uint8Array(await download.data.arrayBuffer()), row.media_type ?? "image/jpeg")
    : null;
  return { row, source, dataUrl };
}

/**
 * One AI pass reads the anchored frame and proposes the room type, the
 * observations and the three pathways. The owner's own naming of the room
 * outranks the model's guess: the label is theirs, the reading is a proposal.
 */
export async function identifyRoom(
  client: Client,
  actor: Actor,
  input: { propertyId: string; roomLabel: string; roomRole: string | null },
) {
  const property = await client
    .from("properties")
    .select("id, formatted_address")
    .eq("id", input.propertyId)
    .maybeSingle();
  fail("Could not read the property", property.error);
  if (!property.data) throw new Error("Property not found");

  const frame = await loadAnchorFrame(client, input.propertyId);
  const meta = readEvidenceMeta(frame.row?.metadata);

  // Guidance belongs to Atlas. Home Flow asks, and shows it as guidance.
  const guidance = await spatialHarmonyGuidance(client, {
    roomType: input.roomLabel,
    roomRole: input.roomRole,
    observationKinds: [...OBSERVATION_KIND_IDS],
  }).catch(() => null);

  const system =
    "You are a residential building designer reading one room for a homeowner. " +
    "You never assert what you cannot see. Every observation must name the visible basis for it. " +
    "Reply with JSON only.";

  const prompt = [
    `Property: ${property.data.formatted_address}.`,
    `The homeowner calls this space: ${input.roomLabel}${input.roomRole ? ` (${input.roomRole})` : ""}.`,
    frame.dataUrl
      ? frame.source === "client_upload"
        ? "The attached photo was taken by the homeowner in this space. Read only what is visible in it."
        : "The attached photo is a street frame of the house. Read only what is visible, and say so in each basis."
      : "No photo is available. Base observations on the address and typical construction for it, and say so in each basis.",
    ...(frame.dataUrl ? anchorPromptLines(meta.anchor) : []),
    ...(guidance ? guidancePromptLines(guidance) : []),
    "",
    "Return JSON with exactly this shape:",
    `{"room_type": string, "observations": [{"kind": "light"|"flow"|"storage"|"condition"|"proportion", "statement": string, "basis": string}], "pathways": [{"tier": "refresh"|"reconfigure"|"rebuild", "intent": string, "scope_summary": string, "indicative_effort": string}]}`,
    "",
    "Rules: 3 to 5 observations, each a single plain sentence a homeowner would understand, and each basis naming what in the frame led to it.",
    "Exactly three pathways, one per tier:",
    ...PATHWAY_TIERS.map((tier) => `- ${tier.id}: ${tier.summary}`),
    "indicative_effort is a plain phrase about disruption and duration, never a price.",
  ]
    .filter(Boolean)
    .join("\n");

  const raw = await generateJson({ system, prompt, referenceDataUrl: frame.dataUrl });
  const reading = readingSchema.parse(raw);

  // The room element is the thing observations and pathways hang off.
  const element = await client
    .from("twin_elements")
    .insert({
      property_id: input.propertyId,
      kind: "room",
      label: input.roomLabel,
      geometry: { x: 0, y: 0, w: 8, h: 6, height: 2.7 },
      attributes: {
        room_type: reading.room_type,
        room_role: input.roomRole,
        // The owner named it, so their label is the truth and the model's read is a note.
        proposed_room_type: reading.room_type,
      },
      source: frame.source === "client_upload" ? "client_upload" : "street_view",
      ...envelope({
        entityType: ENTITY_TYPES.twinElement,
        capturedBy: "home_flow.room_identified",
        confidence: CONFIDENCE.corrected,
      }),
    })
    .select("id, label")
    .single();
  fail("Could not record the room", element.error);
  const elementId = element.data!.id as string;

  const observationConfidence =
    frame.source === "client_upload" ? CONFIDENCE.observed : CONFIDENCE.inferred;

  const observations = await client
    .from("room_observations")
    .insert(
      reading.observations.map((observation) => ({
        property_id: input.propertyId,
        twin_element_id: elementId,
        source_evidence_id: frame.row?.id ?? null,
        observation_kind: observation.kind,
        statement: observation.statement,
        basis: observation.basis,
        ...envelope({
          entityType: ENTITY_TYPES.roomObservation,
          capturedBy: `home_flow.room_reading.${frame.source}`,
          confidence: observationConfidence,
        }),
      })),
    )
    .select("id, observation_kind, statement, basis, confidence, source_evidence_id");
  fail("Could not record the observations", observations.error);
  const observationIds = (observations.data ?? []).map((row) => row.id as string);

  const byTier = new Map(reading.pathways.map((p) => [p.tier as PathwayTier, p]));
  const pathwayRows = PATHWAY_TIERS.map((tier) => {
    const proposed = byTier.get(tier.id);
    return {
      property_id: input.propertyId,
      twin_element_id: elementId,
      pathway_tier: tier.id,
      intent: proposed?.intent ?? tier.summary,
      scope_summary:
        proposed?.scope_summary ??
        `${tier.label} of the ${input.roomLabel.toLowerCase()} — scope to be confirmed on site.`,
      indicative_effort: proposed?.indicative_effort ?? "To be confirmed on site.",
      answers_observation_ids: observationIds,
      ...envelope({
        entityType: ENTITY_TYPES.renovationPathway,
        capturedBy: "home_flow.pathways_proposed",
        confidence: observationConfidence,
      }),
    };
  });

  const pathways = await client
    .from("renovation_pathways")
    .insert(pathwayRows)
    .select("id, pathway_tier, intent, scope_summary, indicative_effort, is_chosen, answers_observation_ids");
  fail("Could not record the pathways", pathways.error);

  // Atlas gets one identity per record, and never the address behind it.
  const elementRegistration = await ensureAtlasEntitySafely(client, {
    entityType: ENTITY_TYPES.twinElement,
    entityId: elementId,
    parentEntityType: ENTITY_TYPES.property,
    parentEntityId: input.propertyId,
    attributes: { kind: "room", proposed_room_type: reading.room_type, read_from: frame.source },
    confidence: CONFIDENCE.corrected,
  });

  /**
   * Observations are event-only until Atlas publishes a kind for them. Asking
   * is still worth it: when the answer is "unsupported" the walkthrough keeps
   * every observation, records the plain reason, and queues no retry — there is
   * nothing to retry, and nothing here depends on sync being on.
   */
  const observationRecords: Record<
    string,
    { status: string; reason: string | null; reasonCode: string | null }
  > = {};
  const observationRegistration = await ensureAtlasEntitySafely(client, {
    entityType: ENTITY_TYPES.roomObservation,
    entityId: observationIds[0] ?? elementId,
    parentEntityType: ENTITY_TYPES.twinElement,
    parentEntityId: elementId,
    attributes: { kind: "room_observation", read_from: frame.source },
    confidence: observationConfidence,
  });
  for (const observationId of observationIds) {
    const registration =
      observationId === observationIds[0]
        ? observationRegistration
        : await ensureAtlasEntitySafely(client, {
            entityType: ENTITY_TYPES.roomObservation,
            entityId: observationId,
            parentEntityType: ENTITY_TYPES.twinElement,
            parentEntityId: elementId,
            attributes: { kind: "room_observation", read_from: frame.source },
            confidence: observationConfidence,
          });
    observationRecords[observationId] = {
      status: registration.status,
      reason: registration.reason ?? null,
      reasonCode: registration.reasonCode ?? null,
    };
    if (registration.status !== "synced" && registration.reason) {
      atlasLog({
        level: "info",
        action: "room_observation.register",
        entityType: ENTITY_TYPES.roomObservation,
        subjectRef: registration.externalRef,
        recordId: observationId,
        reasonCode: registration.reasonCode ?? "unknown",
        detail: registration.reason,
      });
    }
  }

  const bridge = createAtlasBridge(client);
  await bridge.record({
    entityType: ENTITY_TYPES.twinElement,
    entityId: elementId,
    propertyId: input.propertyId,
    eventName: EVENTS.roomIdentified,
    payload: {
      label: input.roomLabel,
      room_role: input.roomRole,
      proposed_room_type: reading.room_type,
      read_from: frame.source,
      source_evidence_id: frame.row?.id ?? null,
    },
    actorId: actor.userId,
    confidence: CONFIDENCE.corrected,
  });
  await bridge.recordMany([
    ...(observations.data ?? []).map((row) => ({
      entityType: ENTITY_TYPES.roomObservation,
      entityId: row.id as string,
      propertyId: input.propertyId,
      parentId: elementId,
      eventName: EVENTS.observationRecorded,
      payload: {
        observation_kind: row.observation_kind,
        statement: row.statement,
        basis: row.basis,
        source_evidence_id: row.source_evidence_id,
      },
      actorId: actor.userId,
      confidence: observationConfidence,
    })),
    ...(pathways.data ?? []).map((row) => ({
      entityType: ENTITY_TYPES.renovationPathway,
      entityId: row.id as string,
      propertyId: input.propertyId,
      parentId: elementId,
      eventName: EVENTS.pathwayProposed,
      payload: { pathway_tier: row.pathway_tier, intent: row.intent },
      actorId: actor.userId,
      confidence: observationConfidence,
    })),
  ]);

  const sourceUrl = frame.row?.storage_path
    ? (
        await client.storage
          .from(frame.row.storage_bucket ?? EVIDENCE_BUCKET)
          .createSignedUrl(frame.row.storage_path, 60 * 60)
      ).data?.signedUrl ?? null
    : null;

  return {
    elementId,
    roomLabel: input.roomLabel,
    proposedRoomType: reading.room_type,
    readFrom: frame.source,
    sourceEvidenceId: frame.row?.id ?? null,
    sourceUrl,
    observations: (observations.data ?? []).map((row) => ({ ...row, sourceUrl })),
    atlas: {
      element: {
        status: elementRegistration.status,
        reason: elementRegistration.reason ?? null,
        reasonCode: elementRegistration.reasonCode ?? null,
      },
      observations: {
        status: observationRegistration.status,
        reason: observationRegistration.reason ?? null,
        reasonCode: observationRegistration.reasonCode ?? null,
      },
      /** Per-record outcomes, so the walkthrough can explain each line. */
      observationRecords,
    },
    pathways: pathways.data ?? [],
    guidance: guidance
      ? {
          domain: guidance.domain,
          knowledgeVersion: guidance.knowledgeVersion,
          freshness: guidance.freshness,
          items: guidance.guidance.slice(0, 5),
        }
      : null,
  };
}

/** The owner picks one way forward. One choice per room. */
export async function choosePathway(client: Client, actor: Actor, pathwayId: string) {
  const found = await client
    .from("renovation_pathways")
    .select("id, property_id, twin_element_id, pathway_tier, intent")
    .eq("id", pathwayId)
    .maybeSingle();
  fail("Could not find that pathway", found.error);
  if (!found.data) throw new Error("Could not find that pathway");

  const clear = await client
    .from("renovation_pathways")
    .update({ is_chosen: false, chosen_at: null })
    .eq("property_id", found.data.property_id)
    .eq("twin_element_id", found.data.twin_element_id as string);
  fail("Could not update the pathways", clear.error);

  const chosen = await client
    .from("renovation_pathways")
    .update({
      is_chosen: true,
      chosen_at: new Date().toISOString(),
      confidence: CONFIDENCE.corrected,
      provenance: provenance("client.pathway_chosen", { note: found.data.pathway_tier }),
      atlas_sync_status: "pending",
    })
    .eq("id", pathwayId)
    .select("id, pathway_tier, intent, scope_summary, indicative_effort, is_chosen, answers_observation_ids")
    .single();
  fail("Could not save that choice", chosen.error);

  await createAtlasBridge(client).record({
    entityType: ENTITY_TYPES.renovationPathway,
    entityId: pathwayId,
    propertyId: found.data.property_id as string,
    parentId: found.data.twin_element_id as string | null,
    eventName: EVENTS.pathwayChosen,
    payload: { pathway_tier: found.data.pathway_tier, intent: found.data.intent },
    actorId: actor.userId,
    confidence: CONFIDENCE.corrected,
  });

  return chosen.data!;
}

/**
 * Preliminary builder scope. Derived, never stored: the chosen pathway, the
 * observations it answers, and the existing material schedule grouped by
 * trade and supplier.
 */
export async function derivePathwayScope(client: Client, propertyId: string) {
  const [pathway, observations, schedule] = await Promise.all([
    client
      .from("renovation_pathways")
      .select("id, pathway_tier, intent, scope_summary, indicative_effort, twin_element_id, answers_observation_ids, confidence")
      .eq("property_id", propertyId)
      .eq("is_chosen", true)
      .maybeSingle(),
    client
      .from("room_observations")
      .select("id, observation_kind, statement, basis, confidence, source_evidence_id")
      .eq("property_id", propertyId)
      .order("created_at"),
    materialSchedule(client, propertyId),
  ]);
  fail("Could not read the chosen pathway", pathway.error);
  if (!pathway.data) return null;

  const element = pathway.data.twin_element_id
    ? await client
        .from("twin_elements")
        .select("id, label, attributes")
        .eq("id", pathway.data.twin_element_id)
        .maybeSingle()
    : null;

  const answered = new Set((pathway.data.answers_observation_ids ?? []) as string[]);
  return {
    pathway: {
      ...pathway.data,
      tierLabel: pathwayTierOf(pathway.data.pathway_tier).label,
    },
    room: element?.data ? { id: element.data.id, label: element.data.label } : null,
    observations: (observations.data ?? []).filter((row) => answered.size === 0 || answered.has(row.id)),
    trades: schedule,
  };
}

/** One anchored render, for the chosen pathway only. */
export async function renderPathway(
  client: Client,
  actor: Actor,
  input: { propertyId: string; pathwayId: string },
) {
  const [pathway, property] = await Promise.all([
    client
      .from("renovation_pathways")
      .select("id, pathway_tier, intent, scope_summary, twin_element_id")
      .eq("id", input.pathwayId)
      .maybeSingle(),
    client.from("properties").select("formatted_address").eq("id", input.propertyId).maybeSingle(),
  ]);
  fail("Could not read the pathway", pathway.error);
  if (!pathway.data) throw new Error("Could not find that pathway");
  if (!property.data) throw new Error("Property not found");

  const [frame, element, observations] = await Promise.all([
    loadAnchorFrame(client, input.propertyId),
    pathway.data.twin_element_id
      ? client.from("twin_elements").select("label, attributes").eq("id", pathway.data.twin_element_id).maybeSingle()
      : Promise.resolve({ data: null }),
    client
      .from("room_observations")
      .select("statement")
      .eq("property_id", input.propertyId)
      .eq("twin_element_id", pathway.data.twin_element_id as string),
  ]);

  const tier = pathwayTierOf(pathway.data.pathway_tier);
  const meta = readEvidenceMeta(frame.row?.metadata);
  const roomLabel = (element?.data as { label?: string | null } | null)?.label ?? "the space";

  const prompt = [
    `Photorealistic concept view of ${roomLabel} in a residential home at ${property.data.formatted_address}.`,
    frame.dataUrl
      ? frame.source === "client_upload"
        ? "The reference photo was taken by the homeowner in this space. Hold its geometry, proportions, window and door placement, ceiling lines and daylight direction. This is the same space, changed."
        : "The reference photo is the real house from the street. Hold its massing, roof form, window placement and street presence."
      : "Read as a modest, well-kept suburban home.",
    ...(frame.dataUrl ? anchorPromptLines(meta.anchor) : []),
    `Show ${tier.prompt}.`,
    `The intent is: ${pathway.data.intent}`,
    `Scope: ${pathway.data.scope_summary}`,
    (observations.data ?? []).length
      ? `It should visibly answer: ${(observations.data ?? []).map((o) => o.statement).join(" ")}`
      : "",
    "Render it warm, softly lit, calm and livable, in the spirit of a quiet architectural photograph.",
    "No text, no watermarks, no people, no floor plan overlays.",
  ]
    .filter(Boolean)
    .join("\n");

  const image = await generateImage(prompt, frame.dataUrl);
  const path = `${input.propertyId}/pathway-${tier.id}-${Date.now()}.png`;
  const upload = await client.storage
    .from(EVIDENCE_BUCKET)
    .upload(path, image.bytes, { contentType: image.contentType, upsert: false });
  fail("Could not store the render", upload.error);

  const insert = await client
    .from("property_evidence")
    .insert({
      property_id: input.propertyId,
      source: "ai_render",
      storage_bucket: EVIDENCE_BUCKET,
      storage_path: path,
      media_type: image.contentType,
      captured_at: new Date().toISOString(),
      notes: `${tier.label} pathway for ${roomLabel} (anchored to ${frame.source.replace("_", " ")})`,
      metadata: {
        pathway_tier: tier.id,
        pathway_id: pathway.data.id,
        twin_element_id: pathway.data.twin_element_id,
        anchor_source: frame.source,
        anchor_evidence_id: frame.row?.id ?? null,
        anchor_focus: meta.anchor?.focus ?? null,
        anchor_captured_at: frame.row?.captured_at ?? frame.row?.created_at ?? null,
        hero_selected: true,
      },
      ...envelope({
        entityType: ENTITY_TYPES.propertyEvidence,
        capturedBy: "home_flow.pathway_render",
        confidence: CONFIDENCE.inferred,
      }),
    })
    .select("id")
    .single();
  fail("Could not record the render", insert.error);

  await createAtlasBridge(client).record({
    entityType: ENTITY_TYPES.propertyEvidence,
    entityId: insert.data!.id as string,
    propertyId: input.propertyId,
    parentId: pathway.data.twin_element_id as string | null,
    eventName: EVENTS.renderGenerated,
    payload: {
      storage_path: path,
      pathway_tier: tier.id,
      anchor: frame.source,
      anchor_evidence_id: frame.row?.id ?? null,
    },
    actorId: actor.userId,
  });

  const signed = await client.storage.from(EVIDENCE_BUCKET).createSignedUrl(path, 60 * 60);
  return {
    evidenceId: insert.data!.id as string,
    url: signed.data?.signedUrl ?? null,
    tier: tier.id,
    anchor: frame.source,
  };
}
