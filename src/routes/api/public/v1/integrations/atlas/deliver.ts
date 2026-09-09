/**
 * Delivery pass for the Home Flow → Atlas direction.
 *
 * Called by a scheduler, never by the app: a customer's walkthrough must never
 * wait on Atlas being reachable. Public prefix, so the shared drain secret is
 * checked here before anything is read or sent. Counts only in the reply.
 */
import { createFileRoute } from "@tanstack/react-router";
import { timingSafeEqual } from "crypto";

function matchesDrainSecret(provided: string, expected: string): boolean {
  const a = Buffer.from(provided, "utf8");
  const b = Buffer.from(expected, "utf8");
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

export const Route = createFileRoute("/api/public/v1/integrations/atlas/deliver")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const expected = process.env["ATLAS_DRAIN_SECRET"];
        if (!expected) return new Response("Not configured", { status: 503 });
        if (!matchesDrainSecret(request.headers.get("x-atlas-drain-secret") ?? "", expected)) {
          return new Response("Unauthorized", { status: 401 });
        }

        const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
        const { deliverPendingOutbound } = await import("@/lib/integration/outbound.server");

        try {
          return Response.json({ delivered: await deliverPendingOutbound(supabaseAdmin, 50) });
        } catch (cause) {
          console.error("Atlas outbound delivery pass failed", cause);
          return new Response("Delivery pass failed", { status: 500 });
        }
      },
    },
  },
});
