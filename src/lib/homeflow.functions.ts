import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { HERO_VIEW_IDS } from "./hero-views";

const propertyId = z.object({ propertyId: z.string().uuid() });

export const registerPropertyFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => z.object({ address: z.string().trim().min(6).max(240) }).parse(input))
  .handler(async ({ data, context }) => {
    const { registerProperty } = await import("./homeflow.server");
    return registerProperty(context.supabase, context.userId, data.address);
  });

export const listPropertiesFn = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { data, error } = await context.supabase
      .from("properties")
      .select("id, display_name, formatted_address, confidence, created_at")
      .order("created_at", { ascending: false });
    if (error) throw new Error(error.message);
    return data ?? [];
  });

export const getTwinFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => propertyId.parse(input))
  .handler(async ({ data, context }) => {
    const { loadTwin } = await import("./homeflow.server");
    return loadTwin(context.supabase, data.propertyId);
  });

export const uploadClientPhotoFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) =>
    z
      .object({
        propertyId: z.string().uuid(),
        dataUrl: z.string().min(32).max(14_000_000),
        mediaType: z.string().min(3).max(60),
        notes: z.string().trim().max(280).optional().nullable(),
        twinElementId: z.string().uuid().optional().nullable(),
        privacy: z
          .object({
            masked: z.boolean(),
            masks: z.number().int().min(0).max(50),
            modes: z.array(z.enum(["blur", "redact"])).max(2),
          })
          .optional()
          .nullable(),
      })
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    const { attachClientPhoto } = await import("./homeflow.server");
    return attachClientPhoto(context.supabase, context.userId, data);
  });

export const setPhotoAnchorFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) =>
    z
      .object({
        evidenceId: z.string().uuid(),
        focus: z.enum(["whole", "roof", "facade", "windows", "interior"]),
        region: z
          .object({
            x: z.number().min(0).max(1),
            y: z.number().min(0).max(1),
            w: z.number().min(0.02).max(1),
            h: z.number().min(0.02).max(1),
          })
          .nullable(),
      })
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    const { setPhotoAnchor } = await import("./homeflow.server");
    return setPhotoAnchor(context.supabase, context.userId, data);
  });

export const listMaterialsFn = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { data, error } = await context.supabase
      .from("material_identities")
      .select("*")
      .order("category")
      .order("display_name");
    if (error) throw new Error(error.message);
    return data ?? [];
  });

export const updateElementFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) =>
    z
      .object({
        elementId: z.string().uuid(),
        geometry: z.object({
          x: z.number(),
          y: z.number(),
          w: z.number().min(1).max(80),
          h: z.number().min(1).max(80),
          height: z.number().min(0).max(30).optional(),
        }),
        intent: z.enum(["move", "resize"]),
      })
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    const { updateElementGeometry } = await import("./homeflow.server");
    return updateElementGeometry(context.supabase, context.userId, data.elementId, data.geometry, data.intent);
  });

export const addElementFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) =>
    z
      .object({
        propertyId: z.string().uuid(),
        kind: z.enum(["room", "roof_plane", "outdoor_zone"]),
        label: z.string().trim().min(1).max(60),
        geometry: z.object({
          x: z.number(),
          y: z.number(),
          w: z.number().min(1).max(80),
          h: z.number().min(1).max(80),
          height: z.number().min(0).max(30).optional(),
        }),
      })
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    const { addElement } = await import("./homeflow.server");
    return addElement(context.supabase, context.userId, data);
  });

export const removeElementFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => z.object({ elementId: z.string().uuid() }).parse(input))
  .handler(async ({ data, context }) => {
    const { removeElement } = await import("./homeflow.server");
    return removeElement(context.supabase, context.userId, data.elementId);
  });

export const applyMaterialFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) =>
    z
      .object({
        propertyId: z.string().uuid(),
        elementId: z.string().uuid(),
        surface: z.enum(["floor", "walls", "ceiling", "cladding", "roof", "ground"]),
        materialId: z.string().uuid(),
      })
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    const { applyMaterial } = await import("./homeflow.server");
    return applyMaterial(context.supabase, context.userId, data);
  });

export const clearApplicationFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => z.object({ applicationId: z.string().uuid() }).parse(input))
  .handler(async ({ data, context }) => {
    const { clearApplication } = await import("./homeflow.server");
    return clearApplication(context.supabase, context.userId, data.applicationId);
  });

export const applyThemeFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) =>
    z.object({ propertyId: z.string().uuid(), themeId: z.string().min(2).max(60) }).parse(input),
  )
  .handler(async ({ data, context }) => {
    const { applyTheme } = await import("./homeflow.server");
    return applyTheme(context.supabase, context.userId, data.propertyId, data.themeId);
  });

export const materialScheduleFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => propertyId.parse(input))
  .handler(async ({ data, context }) => {
    const { materialSchedule } = await import("./homeflow.server");
    return materialSchedule(context.supabase, data.propertyId);
  });

export const renderTwinFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) =>
    z
      .object({ propertyId: z.string().uuid(), view: z.enum(HERO_VIEW_IDS).default("front") })
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    const { renderTwin } = await import("./twin-render.server");
    return renderTwin(context.supabase, context.userId, data.propertyId, data.view);
  });

export const selectHeroRenderFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => z.object({ evidenceId: z.string().uuid() }).parse(input))
  .handler(async ({ data, context }) => {
    const { selectHeroRender } = await import("./twin-render.server");
    return selectHeroRender(context.supabase, context.userId, data.evidenceId);
  });

export const rateRenderFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) =>
    z
      .object({
        evidenceId: z.string().uuid(),
        verdict: z.enum(["accurate", "needs_correction"]),
      })
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    const { rateRender } = await import("./twin-render.server");
    return rateRender(context.supabase, context.userId, data);
  });