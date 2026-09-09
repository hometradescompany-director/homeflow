/**
 * The Atlas → Home Flow receiver.
 *
 * Public prefix because Atlas is an external caller, so every guarantee is
 * enforced inside the handler: signature, freshness, envelope, permission,
 * deduplication, then a durable record. The reply says what was accepted and
 * how it was processed, and nothing about Home Flow's internals.
 *
 * `GET` returns the caller contract so the Atlas side can self-check without a
 * conversation.
 */
import { createFileRoute } from "@tanstack/react-router";

const MAX_BODY_BYTES = 128 * 1024;

export const Route = createFileRoute("/api/public/v1/integrations/atlas/events")({
  server: {
    handlers: {
      GET: async () => {
        const { ET_HEADERS, SIGNATURE_VERSION, replayToleranceSeconds } = await import(
          "@/lib/integration/signature.server"
        );
        const { INBOUND_EVENT_TYPES, ENVELOPE_VERSION, PURPOSES } = await import("@/lib/integration/envelope");
        return Response.json({
          contract: `integration-envelope/v${ENVELOPE_VERSION}`,
          method: "POST",
          content_type: "application/json",
          signature: {
            version: SIGNATURE_VERSION,
            algorithm: "HMAC-SHA256, hex, prefixed with the signature version",
            signed_material: "<timestamp>.<delivery id>.<raw request body>",
            headers: ET_HEADERS,
            replay_tolerance_seconds: replayToleranceSeconds(),
          },
          accepted_event_types: INBOUND_EVENT_TYPES,
          purposes: PURPOSES,
          max_body_bytes: MAX_BODY_BYTES,
          responses: {
            "202": "accepted and recorded",
            "200": "already seen; no second effect",
            "401": "signature missing, stale or wrong",
            "403": "wrong direction or missing scope",
            "422": "envelope invalid or carried forbidden fields",
            "503": "receiver not configured yet",
          },
        });
      },

      POST: async ({ request }) => {
        const declared = Number(request.headers.get("content-length") ?? "0");
        if (Number.isFinite(declared) && declared > MAX_BODY_BYTES) {
          return Response.json({ accepted: false, reason: "body_too_large" }, { status: 413 });
        }

        const rawBody = await request.text();
        if (Buffer.byteLength(rawBody, "utf8") > MAX_BODY_BYTES) {
          return Response.json({ accepted: false, reason: "body_too_large" }, { status: 413 });
        }

        const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
        const { receiveAtlasDelivery } = await import("@/lib/integration/inbound.server");

        try {
          const outcome = await receiveAtlasDelivery(supabaseAdmin, {
            headers: request.headers,
            rawBody,
          });
          return Response.json(outcome.body, { status: outcome.status });
        } catch (cause) {
          console.error("Atlas inbound delivery failed", cause);
          // 500 so Atlas retries: this is Home Flow's fault, not the caller's.
          return Response.json({ accepted: false, reason: "receiver_error" }, { status: 500 });
        }
      },
    },
  },
});
