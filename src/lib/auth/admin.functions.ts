/**
 * One question the operator surfaces ask before rendering: may this person see
 * this? The answer comes from the database role, never from the client.
 */
import { createServerFn } from "@tanstack/react-start";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

export const getAdminAccess = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { data, error } = await context.supabase.rpc("has_role", {
      _user_id: context.userId,
      _role: "admin",
    });
    if (error) return { isAdmin: false, reason: "check_failed" as const };
    return { isAdmin: Boolean(data), reason: data ? ("granted" as const) : ("not_admin" as const) };
  });
