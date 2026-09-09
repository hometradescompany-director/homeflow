/**
 * Operator actions for signing secrets. Admin only.
 *
 * Nothing here returns a secret, and nothing signs bytes the operator chose:
 * the panel can read the shape of a rotation and check a sample the caller
 * already signed, and that is the whole of its power.
 */
import { createServerFn } from "@tanstack/react-start";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { assertWebhookAdmin } from "./admin-auth.server";

export const getWebhookSecretStatus = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await assertWebhookAdmin(context);
    const { describeSecretGroups, signingInstructions } = await import("./secrets-admin.server");
    const groups = describeSecretGroups();
    return {
      groups: groups.map((group) => ({ ...group, instructions: signingInstructions(group.id) })),
    };
  });

export const verifyWebhookSample = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: { groupId: string; rawBody: string; timestamp: string; deliveryId?: string; signature: string }) => {
    if (!input || typeof input.groupId !== "string") throw new Error("Choose which secret to check.");
    if (typeof input.rawBody !== "string" || input.rawBody.length === 0) {
      throw new Error("Paste the exact body that was signed.");
    }
    if (input.rawBody.length > 64_000) throw new Error("That sample is larger than the accepted limit.");
    if (typeof input.timestamp !== "string" || input.timestamp.trim().length === 0) {
      throw new Error("Include the timestamp header value.");
    }
    if (typeof input.signature !== "string" || input.signature.trim().length === 0) {
      throw new Error("Include the signature header value.");
    }
    return {
      groupId: input.groupId,
      rawBody: input.rawBody,
      timestamp: input.timestamp.trim(),
      signature: input.signature,
      ...(input.deliveryId ? { deliveryId: input.deliveryId.trim() } : {}),
    };
  })
  .handler(async ({ data, context }) => {
    await assertWebhookAdmin(context);
    const { verifySampleSignature } = await import("./secrets-admin.server");
    return verifySampleSignature(data);
  });
