/**
 * Outbox drain. Called by a scheduler, not by the app.
 *
 * Public prefix, so it is secured here: a shared secret must match before
 * anything is read or delivered. It reports counts only — no property data,
 * no addresses, no references.
 */
import { createFileRoute } from "@tanstack/react-router";

function unauthorized() {
  return new Response("Unauthorized", { status: 401 });
}

export const Route = createFileRoute("/api/public/atlas/drain")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const expected = process.env["ATLAS_DRAIN_SECRET"];
        if (!expected) return new Response("Not configured", { status: 503 });

        const provided = request.headers.get("x-atlas-drain-secret") ?? "";
        if (provided.length !== expected.length) return unauthorized();
        let mismatch = 0;
        for (let index = 0; index < expected.length; index += 1) {
          mismatch |= provided.charCodeAt(index) ^ expected.charCodeAt(index);
        }
        if (mismatch !== 0) return unauthorized();

        const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
        const { drainOutbox, outboxHealth } = await import("@/lib/atlas/outbox.server");

        try {
          const drained = await drainOutbox(supabaseAdmin, 100);
          return Response.json({ drained, queue: await outboxHealth(supabaseAdmin) });
        } catch (cause) {
          console.error("Atlas drain failed", cause);
          return new Response("Drain failed", { status: 500 });
        }
      },
    },
  },
});