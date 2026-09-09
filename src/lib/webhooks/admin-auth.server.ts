/**
 * One access check for every webhook operator action. Server-only.
 *
 * The role lives in the database, not in the client, so the check runs as the
 * caller against `has_role` before any privileged client is loaded.
 */
export async function assertWebhookAdmin(context: { supabase: any; userId: string }): Promise<void> {
  const { data, error } = await context.supabase.rpc("has_role", {
    _user_id: context.userId,
    _role: "admin",
  });
  if (error) throw new Error(`Could not confirm your access: ${error.message}`);
  if (!data) throw new Error("Forbidden");
}
