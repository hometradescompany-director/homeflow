import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

const guest = z.object({ guestToken: z.string().uuid(), propertyId: z.string().uuid() });

/** Step one of the public walk: a real property from a typed address. */
export const startWalkFn = createServerFn({ method: "POST" })
  .inputValidator((input: unknown) => z.object({ address: z.string().trim().min(6).max(240) }).parse(input))
  .handler(async ({ data }) => {
    const { startWalk } = await import("./demo.server");
    return startWalk(data.address);
  });

export const attachWalkPhotoFn = createServerFn({ method: "POST" })
  .inputValidator((input: unknown) =>
    guest
      .extend({
        dataUrl: z.string().min(32).max(14_000_000),
        mediaType: z.string().min(3).max(60),
        notes: z.string().trim().max(280).optional().nullable(),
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
  .handler(async ({ data }) => {
    const { attachGuestPhoto } = await import("./demo.server");
    const { guestToken, ...rest } = data;
    return attachGuestPhoto(guestToken, rest);
  });

export const identifyWalkRoomFn = createServerFn({ method: "POST" })
  .inputValidator((input: unknown) =>
    guest
      .extend({
        roomLabel: z.string().trim().min(2).max(60),
        roomRole: z.string().trim().max(120).optional().nullable(),
      })
      .parse(input),
  )
  .handler(async ({ data }) => {
    const { identifyGuestRoom } = await import("./demo.server");
    return identifyGuestRoom(data.guestToken, {
      propertyId: data.propertyId,
      roomLabel: data.roomLabel,
      roomRole: data.roomRole ?? null,
    });
  });

export const chooseWalkPathwayFn = createServerFn({ method: "POST" })
  .inputValidator((input: unknown) =>
    guest.extend({ pathwayId: z.string().uuid(), render: z.boolean().default(true) }).parse(input),
  )
  .handler(async ({ data }) => {
    const { chooseGuestPathway } = await import("./demo.server");
    return chooseGuestPathway(data.guestToken, {
      propertyId: data.propertyId,
      pathwayId: data.pathwayId,
      render: data.render,
    });
  });

export const walkScopeFn = createServerFn({ method: "POST" })
  .inputValidator((input: unknown) => guest.parse(input))
  .handler(async ({ data }) => {
    const { guestScope } = await import("./demo.server");
    return guestScope(data.guestToken, data.propertyId);
  });

export const shareWalkFn = createServerFn({ method: "POST" })
  .inputValidator((input: unknown) => guest.parse(input))
  .handler(async ({ data }) => {
    const { shareWalk } = await import("./demo.server");
    return shareWalk(data.guestToken, data.propertyId);
  });

/** Public read of a shared walkthrough. Only safe fields are returned. */
export const sharedWalkFn = createServerFn({ method: "POST" })
  .inputValidator((input: unknown) => z.object({ token: z.string().min(16).max(64) }).parse(input))
  .handler(async ({ data }) => {
    const { loadSharedWalk } = await import("./demo.server");
    return loadSharedWalk(data.token);
  });

/** A guest who signs in keeps the property they just walked through. */
export const claimWalkFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => guest.parse(input))
  .handler(async ({ data, context }) => {
    const { claimWalk } = await import("./demo.server");
    return claimWalk(context.userId, data.guestToken, data.propertyId);
  });

/** Whether guidance actually helped. Goes back to Atlas as an outcome. */
export const rateGuidanceFn = createServerFn({ method: "POST" })
  .inputValidator((input: unknown) =>
    guest
      .extend({
        twinElementId: z.string().uuid().nullable(),
        domain: z.string().trim().min(2).max(60),
        guidanceId: z.string().trim().min(1).max(120),
        knowledgeVersion: z.string().trim().min(1).max(60),
        verdict: z.enum(["helped", "not_relevant", "wrong"]),
        note: z.string().trim().max(280).optional().nullable(),
      })
      .parse(input),
  )
  .handler(async ({ data }) => {
    const { rateGuestGuidance } = await import("./demo.server");
    const { guestToken, ...rest } = data;
    return rateGuestGuidance(guestToken, rest);
  });
