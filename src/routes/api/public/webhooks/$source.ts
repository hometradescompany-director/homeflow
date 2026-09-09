/**
 * Inbound vendor webhook: `POST /api/public/webhooks/:source`.
 *
 * The public prefix means every guard lives behind this door, so the route
 * itself stays thin: read the exact bytes, hand them to the receiver, return
 * its verdict. `GET` publishes the contract a caller needs — headers, signature
 * scheme, size cap, and the event names each source may send.
 */
import { createFileRoute } from "@tanstack/react-router";

import { receiveVendorWebhook } from "@/lib/webhooks/receive.server";
import {
  MAX_WEBHOOK_BODY_BYTES,
  WEBHOOK_SOURCES,
  eventNamesFor,
  isWebhookSource,
} from "@/lib/webhooks/payloads";
import { preflightWebhookRequest } from "@/lib/webhooks/preflight";
import { TENANT_HEADER, WEBHOOK_RATE_LIMITS } from "@/lib/webhooks/rate-limit";
import { metricForReason, recordWebhookMetric } from "@/lib/webhooks/metrics";
import { REPLAY_WINDOW_SECONDS, SIGNATURE_HEADER, TIMESTAMP_HEADER } from "@/lib/webhooks/verify.server";

const noStore = { "Cache-Control": "no-store" } as const;

export const Route = createFileRoute("/api/public/webhooks/$source")({
  server: {
    handlers: {
      POST: async ({ request, params }) => {
        const source = params.source;

        // Cheapest refusals first: nothing below reads the body.
        const rejected = preflightWebhookRequest({
          source,
          contentLength: request.headers.get("content-length"),
          tenant: request.headers.get(TENANT_HEADER),
        });
        if (rejected) {
          recordWebhookMetric(source, metricForReason(rejected.reason));
          return Response.json(rejected.body, {
            status: rejected.status,
            headers: { ...noStore, ...(rejected.headers ?? {}) },
          });
        }
        if (!isWebhookSource(source)) {
          return Response.json(
            { accepted: false, reason: "unknown_source" },
            { status: 404, headers: noStore },
          );
        }

        const rawBody = await request.text();
        const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

        const outcome = await receiveVendorWebhook(supabaseAdmin, {
          source,
          rawBody,
          signature: request.headers.get(SIGNATURE_HEADER),
          timestamp: request.headers.get(TIMESTAMP_HEADER),
          contentLength: request.headers.get("content-length"),
        });

        return Response.json(outcome.body, { status: outcome.status, headers: noStore });
      },

      GET: async () =>
        Response.json(
          {
            endpoint: "/api/public/webhooks/:source",
            method: "POST",
            content_type: "application/json",
            sources: WEBHOOK_SOURCES,
            events: Object.fromEntries(WEBHOOK_SOURCES.map((source) => [source, eventNamesFor(source)])),
            headers: { signature: SIGNATURE_HEADER, timestamp: TIMESTAMP_HEADER, tenant: TENANT_HEADER },
            rate_limits: WEBHOOK_RATE_LIMITS,
            signature_scheme: "hex HMAC-SHA256 of `<timestamp>.<raw body>`, optionally prefixed `sha256=`",
            replay_window_seconds: REPLAY_WINDOW_SECONDS,
            max_body_bytes: MAX_WEBHOOK_BODY_BYTES,
            idempotency: "one receipt per (source, event_id); a redelivery answers 200 with duplicate: true",
            responses: {
              "202": "accepted and handled",
              "200": "already received; nothing applied twice",
              "400": "body is not JSON",
              "401": "signature missing, stale or wrong",
              "404": "unknown source",
              "413": "body over the size cap",
              "429": "rate limit for this source and tenant exceeded; honour Retry-After",
              "422": "envelope, event name or event data rejected",
              "500": "Home Flow could not handle it; safe to retry",
              "503": "signing secret not configured",
            },
          },
          { headers: noStore },
        ),
    },
  },
});
