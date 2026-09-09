/**
 * AI render pass over the twin.
 *
 * The twin state and its applied material identities are the prompt: the
 * render is a projection of the model, not a separate creative artefact.
 * The most recent street view evidence anchors it to the real house.
 */
import type { SupabaseClient } from "@supabase/supabase-js";

import { CONFIDENCE, ENTITY_TYPES, EVENTS, envelope, provenance } from "./heartbeat4";
import { createAtlasBridge } from "./heartbeat4-bridge.server";
import { heroViewOf, readHeroMeta, type HeroViewId } from "./hero-views";
import { anchorPromptLines, readAnchor } from "./photo-anchor";
import { blockOf, SURFACE_LABEL, type SurfaceKey, type TwinElement } from "./twin-model";
import { generateImage, toDataUrl } from "./image-gateway.server";

const EVIDENCE_BUCKET = "property-evidence";

/** What the owner says about a render's likeness to their own photo. */
export const RENDER_VERDICTS = ["accurate", "needs_correction"] as const;
export type RenderVerdict = (typeof RENDER_VERDICTS)[number];

export function readVerdict(metadata: unknown): RenderVerdict | null {
  const value = (metadata as Record<string, unknown> | null)?.["render_feedback"];
  return RENDER_VERDICTS.includes(value as RenderVerdict) ? (value as RenderVerdict) : null;
}

/**
 * Past verdicts steer the next pass. "Needs correction" means the likeness
 * failed, so the reference photo gets held harder; "accurate" means the last
 * read of the house was right and should be repeated.
 */
function feedbackPromptLines(rows: Array<{ metadata: unknown }>) {
  let corrections = 0;
  let accurate = 0;
  for (const row of rows) {
    const verdict = readVerdict(row.metadata);
    if (verdict === "needs_correction") corrections += 1;
    if (verdict === "accurate") accurate += 1;
  }
  const lines: string[] = [];
  if (corrections) {
    lines.push(
      `The homeowner rejected ${corrections} earlier attempt${corrections > 1 ? "s" : ""} as not matching their photo. Copy the reference photo's geometry far more literally: identical roof pitch and overhang, identical window and door count, size and position, identical wall proportions and storey height, identical daylight direction. Change only materials and dressing.`,
    );
  }
  if (accurate) {
    lines.push(
      "The homeowner confirmed earlier renders read as their real home — keep that same interpretation of the structure.",
    );
  }
  return lines;
}

function describeTwin(
  elements: TwinElement[],
  applications: Array<{
    surface: string | null;
    twin_element_id: string | null;
    material: { display_name: string; colour: string | null; finish: string | null; manufacturer: string | null } | null;
  }>,
) {
  const byElement = new Map<string, string[]>();
  for (const app of applications) {
    if (!app.twin_element_id || !app.material) continue;
    const label = SURFACE_LABEL[(app.surface ?? "floor") as SurfaceKey] ?? app.surface;
    const parts = [app.material.display_name, app.material.colour, app.material.finish].filter(Boolean);
    const list = byElement.get(app.twin_element_id) ?? [];
    list.push(`${label}: ${parts.join(", ")}`);
    byElement.set(app.twin_element_id, list);
  }

  return elements
    .filter((el) => el.kind === "room" || el.kind === "roof_plane" || el.kind === "outdoor_zone")
    .map((el) => {
      const b = blockOf(el);
      const materials = byElement.get(el.id) ?? [];
      const size = `${(b.w * 0.5).toFixed(1)}m x ${(b.h * 0.5).toFixed(1)}m`;
      return `- ${el.label ?? el.kind} (${el.kind.replace("_", " ")}, ${size})${
        materials.length ? ` — ${materials.join("; ")}` : ""
      }`;
    })
    .join("\n");
}

export async function renderTwin(
  client: SupabaseClient,
  userId: string,
  propertyId: string,
  viewId: HeroViewId = "front",
) {
  const view = heroViewOf(viewId);
  const [{ data: property }, { data: elements }, { data: applications }, { data: uploads }, { data: streetView }, { data: pastRenders }] =
    await Promise.all([
    client.from("properties").select("formatted_address").eq("id", propertyId).maybeSingle(),
    client.from("twin_elements").select("*").eq("property_id", propertyId),
    client
      .from("material_applications")
      .select("surface, twin_element_id, material:material_identities(display_name, colour, finish, manufacturer)")
      .eq("property_id", propertyId),
    client
      .from("property_evidence")
      .select("id, storage_bucket, storage_path, media_type, notes, metadata, captured_at, created_at")
      .eq("property_id", propertyId)
      .eq("source", "client_upload")
      .order("created_at", { ascending: false })
      .limit(1),
    client
      .from("property_evidence")
      .select("id, storage_bucket, storage_path, media_type, metadata, captured_at, created_at")
      .eq("property_id", propertyId)
      .eq("source", "street_view")
      .order("created_at", { ascending: false })
      .limit(1),
    client
      .from("property_evidence")
      .select("metadata")
      .eq("property_id", propertyId)
      .eq("source", "ai_render")
      .order("created_at", { ascending: false })
      .limit(12),
  ]);

  if (!property) throw new Error("Property not found");

  let reference: string | null = null;
  // The owner's own photo outranks the street frame: they stood there.
  const shot = (uploads?.[0] ?? streetView?.[0]) as
    | {
        id: string;
        storage_bucket: string | null;
        storage_path: string | null;
        media_type: string | null;
        notes?: string | null;
        metadata?: unknown;
        captured_at?: string | null;
        created_at?: string | null;
      }
    | undefined;
  const anchor: "client_upload" | "street_view" | "none" = uploads?.[0]
    ? "client_upload"
    : streetView?.[0]
      ? "street_view"
      : "none";
  if (shot?.storage_path) {
    const download = await client.storage
      .from(shot.storage_bucket ?? EVIDENCE_BUCKET)
      .download(shot.storage_path);
    if (download.data) {
      reference = toDataUrl(new Uint8Array(await download.data.arrayBuffer()), shot.media_type ?? "image/jpeg");
    }
  }

  const description = describeTwin(
    (elements ?? []) as unknown as TwinElement[],
    (applications ?? []) as never,
  );

  const prompt = [
    "Photorealistic exterior-and-interior concept view of a single residential home, generated from a spatial model.",
    `Vantage point — ${view.label}: ${view.prompt}`,
    anchor === "client_upload" && reference
      ? "The reference photo was taken by the homeowner at this property. Keep its geometry, proportions, window and door placement, ceiling lines and daylight direction faithfully — this is the same space, redressed."
      : reference
        ? "Keep the massing, roof form, window placement and street presence of the reference photo of the real house."
        : "Read as a modest suburban single-storey home.",
    ...(reference ? anchorPromptLines(readAnchor(shot?.metadata)) : []),
    ...(reference ? feedbackPromptLines((pastRenders ?? []) as Array<{ metadata: unknown }>) : []),
    reference
      ? "Hold the anchored geometry and materials even though the camera has moved: this is the same house seen from a different position, not a different house."
      : "",
    anchor === "client_upload" && shot?.notes ? `Owner's note about the photo: ${shot.notes}` : "",
    "The home is composed of these spaces and selected materials:",
    description || "- A modest single-storey home",
    "Render it warm, softly lit, calm and livable, in the spirit of a quiet architectural photograph.",
    "No text, no watermarks, no people, no floor plan overlays.",
  ]
    .filter(Boolean)
    .join("\n");

  const image = await generateImage(prompt, reference);
  const path = `${propertyId}/render-${view.id}-${Date.now()}.png`;
  const upload = await client.storage
    .from(EVIDENCE_BUCKET)
    .upload(path, image.bytes, { contentType: image.contentType, upsert: false });
  if (upload.error) throw new Error(`Could not store the render: ${upload.error.message}`);

  const insert = await client
    .from("property_evidence")
    .insert({
      property_id: propertyId,
      source: "ai_render",
      storage_bucket: EVIDENCE_BUCKET,
      storage_path: path,
      media_type: image.contentType,
      captured_at: new Date().toISOString(),
      notes: `${view.label} hero preview over the current twin state (anchored to ${anchor.replace("_", " ")})`,
      metadata: {
        hero_view: view.id,
        anchor_source: anchor,
        // The exact frame this render was grown from, so the timeline can point back at it.
        anchor_evidence_id: shot?.id ?? null,
        anchor_focus: readAnchor(shot?.metadata)?.focus ?? null,
        anchor_captured_at: shot?.captured_at ?? shot?.created_at ?? null,
      },
      ...envelope({
        entityType: ENTITY_TYPES.propertyEvidence,
        capturedBy: "home_flow.twin_render",
        confidence: CONFIDENCE.inferred,
      }),
    })
    .select("id")
    .single();
  if (insert.error) throw new Error(`Could not record the render: ${insert.error.message}`);

  await createAtlasBridge(client).record({
    entityType: ENTITY_TYPES.propertyEvidence,
    entityId: insert.data!.id,
    propertyId,
    eventName: EVENTS.renderGenerated,
    payload: { storage_path: path, anchor, hero_view: view.id, anchor_evidence_id: shot?.id ?? null },
    actorId: userId,
  });

  const signed = await client.storage.from(EVIDENCE_BUCKET).createSignedUrl(path, 60 * 60);
  return {
    evidenceId: insert.data!.id as string,
    view: view.id,
    viewLabel: view.label,
    url: signed.data?.signedUrl ?? null,
    anchor,
    focus: readAnchor(shot?.metadata)?.focus ?? null,
  };
}

/**
 * The owner picks which vantage point is *the* hero. One selection per
 * property: the others stay in the timeline as alternates.
 */
export async function selectHeroRender(client: SupabaseClient, userId: string, evidenceId: string) {
  const found = await client
    .from("property_evidence")
    .select("id, property_id, metadata")
    .eq("id", evidenceId)
    .maybeSingle();
  if (found.error) throw new Error(`Could not find that preview: ${found.error.message}`);
  if (!found.data) throw new Error("Could not find that preview");
  const propertyId = found.data.property_id as string;

  const siblings = await client
    .from("property_evidence")
    .select("id, metadata")
    .eq("property_id", propertyId)
    .eq("source", "ai_render");
  if (siblings.error) throw new Error(`Could not read the previews: ${siblings.error.message}`);

  for (const row of siblings.data ?? []) {
    const meta = { ...((row.metadata as Record<string, unknown> | null) ?? {}) };
    const shouldSelect = row.id === evidenceId;
    if (meta["hero_selected"] === shouldSelect || (!shouldSelect && meta["hero_selected"] == null)) continue;
    meta["hero_selected"] = shouldSelect;
    const update = await client
      .from("property_evidence")
      .update({
        metadata: meta,
        ...(shouldSelect
          ? { confidence: CONFIDENCE.corrected, provenance: provenance("client.hero_selected"), atlas_sync_status: "pending" as const }
          : {}),
      })
      .eq("id", row.id);
    if (update.error) throw new Error(`Could not save that pick: ${update.error.message}`);
  }

  const chosen = readHeroMeta(found.data.metadata);
  await createAtlasBridge(client).record({
    entityType: ENTITY_TYPES.propertyEvidence,
    entityId: evidenceId,
    propertyId,
    eventName: EVENTS.heroSelected,
    payload: { hero_view: chosen.view },
    actorId: userId,
    confidence: CONFIDENCE.corrected,
  });

  return { id: evidenceId, view: chosen.view, label: heroViewOf(chosen.view).label };
}

/**
 * The owner's verdict on a render's likeness. It is recorded on the render
 * itself so every later pass over this property can read it back.
 */
export async function rateRender(
  client: SupabaseClient,
  userId: string,
  input: { evidenceId: string; verdict: RenderVerdict },
) {
  const found = await client
    .from("property_evidence")
    .select("id, property_id, metadata")
    .eq("id", input.evidenceId)
    .maybeSingle();
  if (found.error) throw new Error(`Could not find that render: ${found.error.message}`);
  if (!found.data) throw new Error("Could not find that render");

  const meta = { ...((found.data.metadata as Record<string, unknown> | null) ?? {}) };
  meta["render_feedback"] = input.verdict;
  meta["render_feedback_at"] = new Date().toISOString();

  const update = await client
    .from("property_evidence")
    .update({
      metadata: meta,
      // A human looked at it: that outranks the model's own guess either way.
      confidence: input.verdict === "accurate" ? CONFIDENCE.corrected : CONFIDENCE.inferred,
      provenance: provenance("client.render_feedback"),
      atlas_sync_status: "pending" as const,
    })
    .eq("id", input.evidenceId);
  if (update.error) throw new Error(`Could not save that feedback: ${update.error.message}`);

  await createAtlasBridge(client).record({
    entityType: ENTITY_TYPES.propertyEvidence,
    entityId: input.evidenceId,
    propertyId: found.data.property_id as string,
    eventName: EVENTS.renderRated,
    payload: { verdict: input.verdict, hero_view: readHeroMeta(found.data.metadata).view },
    actorId: userId,
    confidence: CONFIDENCE.corrected,
  });

  return { id: input.evidenceId, verdict: input.verdict };
}