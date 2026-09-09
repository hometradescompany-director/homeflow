/**
 * Home Flow domain operations. Server-only.
 *
 * Every write goes through the Heartbeat4 bridge so the twin is an event
 * history first and a current-state projection second.
 */
import type { SupabaseClient } from "@supabase/supabase-js";

import { createAtlasBridge } from "./heartbeat4-bridge.server";
import { CONFIDENCE, ENTITY_TYPES, EVENTS, STEWARDSHIP, envelope, provenance } from "./heartbeat4";
import { captureAerial, captureStreetView, geocodeAddress } from "./maps.server";
import { focusOf, type AnchorFocusId, type AnchorRegion } from "./photo-anchor";
import { SEED_TWIN, THEME_PRESETS, type SurfaceKey } from "./twin-model";

const EVIDENCE_BUCKET = "property-evidence";

type Client = SupabaseClient;

function fail(context: string, error: { message: string } | null) {
  if (error) throw new Error(`${context}: ${error.message}`);
}

function required<T>(context: string, error: { message: string } | null, data: T | null): T {
  fail(context, error);
  if (data == null) throw new Error(`${context}: nothing was returned`);
  return data;
}

export async function registerProperty(
  client: Client,
  userId: string | null,
  address: string,
  guestToken?: string | null,
) {
  const geo = await geocodeAddress(address);

  const { data: property, error } = await client
    .from("properties")
    .insert({
      owner_id: userId,
      guest_token: guestToken ?? null,
      display_name: geo.formattedAddress.split(",")[0] ?? null,
      formatted_address: geo.formattedAddress,
      place_id: geo.placeId,
      latitude: geo.lat,
      longitude: geo.lng,
      source: "street_view",
      ...envelope({
        entityType: ENTITY_TYPES.property,
        capturedBy: "google_maps.geocoding",
        confidence: CONFIDENCE.observed,
        stewardship: STEWARDSHIP.homeFlow,
        reference: geo.placeId ?? address,
      }),
    })
    .select("*")
    .single();
  fail("Could not register the property", error);

  const bridge = createAtlasBridge(client);
  await bridge.record({
    entityType: ENTITY_TYPES.property,
    entityId: property.id,
    propertyId: property.id,
    eventName: EVENTS.propertyRegistered,
    payload: { formatted_address: geo.formattedAddress, place_id: geo.placeId },
    actorId: userId,
    confidence: CONFIDENCE.observed,
  });

  // Imagery is evidence, not a precondition. A missing street frame or an
  // unavailable aerial API must never stop the property from existing.
  await Promise.all(
    (["street_view", "aerial"] as const).map((kind) =>
      captureEvidence(client, userId, property.id, geo.lat, geo.lng, kind).catch((cause: unknown) => {
        console.warn(
          `[home_flow] ${kind} capture unavailable for ${property.id}:`,
          cause instanceof Error ? cause.message : cause,
        );
        return null;
      }),
    ),
  );
  await seedTwin(client, userId, property.id);

  return { propertyId: property.id as string, formattedAddress: geo.formattedAddress };
}

export async function captureEvidence(
  client: Client,
  userId: string | null,
  propertyId: string,
  lat: number,
  lng: number,
  kind: "street_view" | "aerial",
) {
  const captured = kind === "street_view" ? await captureStreetView(lat, lng) : await captureAerial(lat, lng);
  if (!captured) return null;

  const ext = captured.contentType.includes("png") ? "png" : "jpg";
  const path = `${propertyId}/${kind}-${Date.now()}.${ext}`;
  const upload = await client.storage
    .from(EVIDENCE_BUCKET)
    .upload(path, captured.bytes, { contentType: captured.contentType, upsert: false });
  fail("Could not store the captured imagery", upload.error);

  const insert = await client
    .from("property_evidence")
    .insert({
      property_id: propertyId,
      source: kind,
      storage_bucket: EVIDENCE_BUCKET,
      storage_path: path,
      media_type: captured.contentType,
      captured_at: captured.capturedAt,
      ...envelope({
        entityType: ENTITY_TYPES.propertyEvidence,
        capturedBy: `google_maps.${kind}`,
        confidence: kind === "street_view" ? CONFIDENCE.observed : CONFIDENCE.inferred,
      }),
    })
    .select("id")
    .single();
  const data = required("Could not record the evidence", insert.error, insert.data);

  await createAtlasBridge(client).record({
    entityType: ENTITY_TYPES.propertyEvidence,
    entityId: data.id,
    propertyId,
    eventName: EVENTS.evidenceCaptured,
    payload: { source: kind, storage_path: path, captured_at: captured.capturedAt },
    actorId: userId,
  });
  return data.id as string;
}

/**
 * Client-supplied photographs. These are the strongest anchor we have for a
 * home: the owner stood there. They are recorded as evidence like any other
 * capture, so the render and the timeline read from one place.
 */
export async function attachClientPhoto(
  client: Client,
  userId: string | null,
  input: {
    propertyId: string;
    dataUrl: string;
    mediaType: string;
    notes?: string | null;
    twinElementId?: string | null;
    privacy?: { masked: boolean; masks: number; modes: string[] } | null;
  },
) {
  const match = input.dataUrl.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/);
  if (!match) throw new Error("That file didn’t look like an image");
  const bytes = Uint8Array.from(atob(match[2]!), (c) => c.charCodeAt(0));
  if (bytes.byteLength > 10 * 1024 * 1024) throw new Error("Photos need to be under 10MB");
  const contentType = match[1]!;
  const ext = contentType.includes("png") ? "png" : contentType.includes("webp") ? "webp" : "jpg";
  const path = `${input.propertyId}/client-${Date.now()}.${ext}`;

  const upload = await client.storage
    .from(EVIDENCE_BUCKET)
    .upload(path, bytes, { contentType, upsert: false });
  fail("Could not store your photo", upload.error);

  const insert = await client
    .from("property_evidence")
    .insert({
      property_id: input.propertyId,
      source: "client_upload",
      storage_bucket: EVIDENCE_BUCKET,
      storage_path: path,
      media_type: contentType,
      captured_at: new Date().toISOString(),
      notes: input.notes ?? null,
      metadata: {
        ...(input.twinElementId ? { twin_element_id: input.twinElementId } : {}),
        ...(input.privacy ? { privacy: input.privacy } : {}),
      },
      ...envelope({
        entityType: ENTITY_TYPES.propertyEvidence,
        capturedBy: "client.photo_upload",
        confidence: CONFIDENCE.corrected,
        stewardship: STEWARDSHIP.client,
      }),
    })
    .select("id")
    .single();
  const data = required("Could not record your photo", insert.error, insert.data);

  await createAtlasBridge(client).record({
    entityType: ENTITY_TYPES.propertyEvidence,
    entityId: data.id,
    propertyId: input.propertyId,
    parentId: input.twinElementId ?? null,
    eventName: EVENTS.evidenceCaptured,
    payload: { source: "client_upload", storage_path: path, notes: input.notes ?? null },
    actorId: userId,
    confidence: CONFIDENCE.corrected,
  });

  const signed = await client.storage.from(EVIDENCE_BUCKET).createSignedUrl(path, 60 * 60);
  return { id: data.id as string, url: signed.data?.signedUrl ?? null };
}

/**
 * Record which part of a photo anchors the render. The photo record stays
 * untouched; only the owner's reading of it changes, and that reading is an
 * event on the property timeline.
 */
export async function setPhotoAnchor(
  client: Client,
  userId: string,
  input: { evidenceId: string; focus: AnchorFocusId; region: AnchorRegion | null },
) {
  const existing = await client
    .from("property_evidence")
    .select("id, property_id, metadata")
    .eq("id", input.evidenceId)
    .maybeSingle();
  const row = required("Could not find that photo", existing.error, existing.data);

  const metadata = {
    ...((row.metadata as Record<string, unknown> | null) ?? {}),
    anchor: { focus: input.focus, region: input.region },
  };

  const updated = await client
    .from("property_evidence")
    .update({
      metadata,
      confidence: CONFIDENCE.corrected,
      provenance: provenance("client.anchor_selected", { note: input.focus }),
      atlas_sync_status: "pending",
    })
    .eq("id", input.evidenceId)
    .select("id")
    .single();
  fail("Could not save that anchor", updated.error);

  await createAtlasBridge(client).record({
    entityType: ENTITY_TYPES.propertyEvidence,
    entityId: input.evidenceId,
    propertyId: row.property_id as string,
    eventName: EVENTS.anchorSelected,
    payload: { focus: input.focus, region: input.region },
    actorId: userId,
    confidence: CONFIDENCE.corrected,
  });

  return { id: input.evidenceId, focus: input.focus, label: focusOf(input.focus).label };
}

export async function seedTwin(client: Client, userId: string | null, propertyId: string) {
  const rows = SEED_TWIN.map((seed) => ({
    property_id: propertyId,
    kind: seed.kind,
    label: seed.label,
    geometry: seed.geometry as unknown as Record<string, unknown>,
    ...envelope({
      entityType: ENTITY_TYPES.twinElement,
      capturedBy: "home_flow.seed",
      confidence: CONFIDENCE.inferred,
    }),
  }));
  const { data, error } = await client.from("twin_elements").insert(rows).select("id, kind, label");
  fail("Could not seed the twin", error);

  await createAtlasBridge(client).recordMany(
    (data ?? []).map((el) => ({
      entityType: ENTITY_TYPES.twinElement,
      entityId: el.id,
      propertyId,
      eventName: EVENTS.twinSeeded,
      payload: { kind: el.kind, label: el.label },
      actorId: userId,
      confidence: CONFIDENCE.inferred,
    })),
  );
  return data;
}

export async function loadTwin(client: Client, propertyId: string) {
  const [property, elements, evidence, applications, events] = await Promise.all([
    client.from("properties").select("*").eq("id", propertyId).maybeSingle(),
    client.from("twin_elements").select("*").eq("property_id", propertyId).order("created_at"),
    client
      .from("property_evidence")
      .select("*")
      .eq("property_id", propertyId)
      .order("created_at", { ascending: false }),
    client
      .from("material_applications")
      .select("*, material:material_identities(*)")
      .eq("property_id", propertyId),
    client
      .from("property_events")
      .select("id, event_name, payload, occurred_at, confidence")
      .eq("property_id", propertyId)
      .order("occurred_at", { ascending: false })
      .limit(40),
  ]);

  fail("Could not load the property", property.error);
  if (!property.data) throw new Error("Property not found");
  fail("Could not load the twin", elements.error);
  fail("Could not load evidence", evidence.error);
  fail("Could not load materials", applications.error);

  const signed = await Promise.all(
    (evidence.data ?? []).map(async (item) => {
      if (!item.storage_path) return { ...item, url: item.external_url };
      const { data } = await client.storage
        .from(item.storage_bucket ?? EVIDENCE_BUCKET)
        .createSignedUrl(item.storage_path, 60 * 60);
      return { ...item, url: data?.signedUrl ?? null };
    }),
  );

  return {
    property: property.data,
    elements: elements.data ?? [],
    evidence: signed,
    applications: applications.data ?? [],
    events: events.data ?? [],
  };
}

export async function updateElementGeometry(
  client: Client,
  userId: string,
  elementId: string,
  geometry: Record<string, unknown>,
  intent: "move" | "resize",
) {
  const updated = await client
    .from("twin_elements")
    .update({
      geometry,
      confidence: CONFIDENCE.corrected,
      provenance: provenance("home_flow.direct_edit", { note: intent }),
      atlas_sync_status: "pending",
    })
    .eq("id", elementId)
    .select("id, property_id, kind, label")
    .single();
  const data = required("Could not update that part of the home", updated.error, updated.data);

  await createAtlasBridge(client).record({
    entityType: ENTITY_TYPES.twinElement,
    entityId: data.id,
    propertyId: data.property_id,
    eventName: intent === "move" ? EVENTS.twinElementMoved : EVENTS.twinElementResized,
    payload: { geometry, label: data.label, kind: data.kind },
    actorId: userId,
    confidence: CONFIDENCE.corrected,
  });
  return data;
}

export async function addElement(
  client: Client,
  userId: string,
  input: { propertyId: string; kind: string; label: string; geometry: Record<string, unknown>; parentId?: string | null },
) {
  const { data, error } = await client
    .from("twin_elements")
    .insert({
      property_id: input.propertyId,
      parent_element_id: input.parentId ?? null,
      kind: input.kind as never,
      label: input.label,
      geometry: input.geometry,
      ...envelope({
        entityType: ENTITY_TYPES.twinElement,
        capturedBy: "home_flow.direct_edit",
        confidence: CONFIDENCE.corrected,
      }),
    })
    .select("*")
    .single();
  fail("Could not add that to the home", error);

  await createAtlasBridge(client).record({
    entityType: ENTITY_TYPES.twinElement,
    entityId: data.id,
    propertyId: input.propertyId,
    parentId: input.parentId ?? null,
    eventName: EVENTS.twinElementAdded,
    payload: { kind: input.kind, label: input.label, geometry: input.geometry },
    actorId: userId,
    confidence: CONFIDENCE.corrected,
  });
  return data;
}

export async function removeElement(client: Client, userId: string, elementId: string) {
  const found = await client
    .from("twin_elements")
    .select("id, property_id, kind, label")
    .eq("id", elementId)
    .single();
  const existing = required("Could not find that part of the home", found.error, found.data);

  const { error } = await client.from("twin_elements").delete().eq("id", elementId);
  fail("Could not remove that part of the home", error);

  await createAtlasBridge(client).record({
    entityType: ENTITY_TYPES.twinElement,
    entityId: existing.id,
    propertyId: existing.property_id,
    eventName: EVENTS.twinElementRemoved,
    payload: { kind: existing.kind, label: existing.label },
    actorId: userId,
  });
  return { id: existing.id as string };
}

export async function applyMaterial(
  client: Client,
  userId: string,
  input: { propertyId: string; elementId: string; surface: SurfaceKey; materialId: string },
) {
  await client
    .from("material_applications")
    .delete()
    .eq("twin_element_id", input.elementId)
    .eq("surface", input.surface);

  const { data, error } = await client
    .from("material_applications")
    .insert({
      property_id: input.propertyId,
      twin_element_id: input.elementId,
      material_identity_id: input.materialId,
      surface: input.surface,
      status: "proposed",
      ...envelope({
        entityType: ENTITY_TYPES.materialApplication,
        capturedBy: "home_flow.material_pick",
        confidence: CONFIDENCE.corrected,
      }),
    })
    .select("*, material:material_identities(*)")
    .single();
  fail("Could not apply that material", error);

  // Applying a material is evidence about the material identity, not just the home.
  await createAtlasBridge(client).recordMany([
    {
      entityType: ENTITY_TYPES.materialApplication,
      entityId: data.id,
      propertyId: input.propertyId,
      parentId: input.elementId,
      eventName: EVENTS.materialApplied,
      payload: { surface: input.surface, material_identity_id: input.materialId },
      actorId: userId,
      confidence: CONFIDENCE.corrected,
    },
    {
      entityType: ENTITY_TYPES.materialIdentity,
      entityId: input.materialId,
      propertyId: input.propertyId,
      eventName: EVENTS.materialApplied,
      payload: { applied_to_element: input.elementId, surface: input.surface },
      actorId: userId,
      confidence: CONFIDENCE.corrected,
    },
  ]);
  return data;
}

export async function clearApplication(client: Client, userId: string, applicationId: string) {
  const found = await client
    .from("material_applications")
    .select("id, property_id, twin_element_id, surface")
    .eq("id", applicationId)
    .single();
  const existing = required("Could not find that material", found.error, found.data);

  const { error } = await client.from("material_applications").delete().eq("id", applicationId);
  fail("Could not clear that material", error);

  await createAtlasBridge(client).record({
    entityType: ENTITY_TYPES.materialApplication,
    entityId: existing.id,
    propertyId: existing.property_id,
    eventName: EVENTS.materialCleared,
    payload: { surface: existing.surface, element: existing.twin_element_id },
    actorId: userId,
  });
  return { id: existing.id as string };
}

export async function applyTheme(client: Client, userId: string, propertyId: string, themeId: string) {
  const theme = THEME_PRESETS.find((t) => t.id === themeId);
  if (!theme) throw new Error("Unknown theme");

  const [{ data: elements, error: elErr }, { data: materials, error: matErr }] = await Promise.all([
    client.from("twin_elements").select("id, kind").eq("property_id", propertyId),
    client.from("material_identities").select("id, category, attributes:physical, display_name"),
  ]);
  fail("Could not read the twin", elErr);
  fail("Could not read the material library", matErr);

  const byCategory = new Map<string, string>();
  for (const m of materials ?? []) {
    if (!byCategory.has(m.category)) byCategory.set(m.category, m.id);
  }

  const surfacesFor: Record<string, SurfaceKey[]> = {
    room: ["floor", "walls"],
    roof_plane: ["roof"],
    outdoor_zone: [],
  };

  let applied = 0;
  for (const el of elements ?? []) {
    for (const surface of surfacesFor[el.kind] ?? []) {
      const category = theme.surfaces[surface];
      const materialId = category ? byCategory.get(category) : undefined;
      if (!materialId) continue;
      await applyMaterial(client, userId, { propertyId, elementId: el.id, surface, materialId });
      applied += 1;
    }
  }

  await createAtlasBridge(client).record({
    entityType: ENTITY_TYPES.property,
    entityId: propertyId,
    propertyId,
    eventName: EVENTS.themeApplied,
    payload: { theme: theme.id, surfaces_applied: applied },
    actorId: userId,
    confidence: CONFIDENCE.corrected,
  });
  return { applied, theme: theme.name };
}

export async function materialSchedule(client: Client, propertyId: string) {
  const { data, error } = await client
    .from("material_applications")
    .select("id, surface, quantity, unit, status, twin_element:twin_elements(label, kind, geometry), material:material_identities(*)")
    .eq("property_id", propertyId);
  fail("Could not build the schedule", error);

  type ScheduleLine = {
    id: string;
    surface: string | null;
    quantity: number | null;
    unit: string | null;
    status: string;
    location: string;
    materialName: string;
    manufacturer: string | null;
    sku: string | null;
    colour: string | null;
    finish: string | null;
  };
  const groups = new Map<string, { trade: string; supplier: string; lines: ScheduleLine[] }>();
  for (const row of data ?? []) {
    const material = row.material as {
      trade?: string | null;
      supplier_name?: string | null;
      display_name?: string;
      manufacturer?: string | null;
      sku?: string | null;
      colour?: string | null;
      finish?: string | null;
    } | null;
    const element = row.twin_element as { label?: string | null; kind?: string } | null;
    const trade = material?.trade ?? "General";
    const supplier = material?.supplier_name ?? "Unassigned supplier";
    const key = `${trade}::${supplier}`;
    if (!groups.has(key)) groups.set(key, { trade, supplier, lines: [] });
    groups.get(key)!.lines.push({
      id: row.id,
      surface: row.surface,
      quantity: row.quantity,
      unit: row.unit,
      status: row.status,
      location: element?.label ?? element?.kind ?? "Home",
      materialName: material?.display_name ?? "Unspecified material",
      manufacturer: material?.manufacturer ?? null,
      sku: material?.sku ?? null,
      colour: material?.colour ?? null,
      finish: material?.finish ?? null,
    });
  }
  return Array.from(groups.values()).sort((a, b) => a.trade.localeCompare(b.trade));
}