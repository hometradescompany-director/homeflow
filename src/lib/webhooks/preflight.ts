/**
 * Routing-layer preflight for inbound vendor webhooks. Pure, no I/O.
 *
 * The cheapest refusals happen before a single byte of body is read: an unknown
 * source, and a declared content length above the cap. Reading a body only to
 * discard it costs memory the boundary does not have to spend, so the routing
 * layer asks this question first and answers the caller directly.
 */
import { MAX_WEBHOOK_BODY_BYTES, isWebhookSource } from "./payloads";
import { checkWebhookRateLimit } from "./rate-limit";

export type PreflightRejection = {
  status: number;
  reason: "unknown_source" | "body_too_large" | "rate_limited";
  body: Record<string, unknown>;
  headers?: Record<string, string>;
};

/**
 * Returns a rejection when the request can be refused without reading the body,
 * or `null` when the receiver should take over.
 */
export function preflightWebhookRequest(input: {
  source: string;
  contentLength: string | null;
  tenant?: string | null;
  now?: number;
  skipRateLimit?: boolean;
}): PreflightRejection | null {
  if (!isWebhookSource(input.source)) {
    return { status: 404, reason: "unknown_source", body: { accepted: false, reason: "unknown_source" } };
  }

  const declared = Number(input.contentLength ?? "");
  if (Number.isFinite(declared) && declared > MAX_WEBHOOK_BODY_BYTES) {
    return {
      status: 413,
      reason: "body_too_large",
      body: { accepted: false, reason: "body_too_large", max_body_bytes: MAX_WEBHOOK_BODY_BYTES },
    };
  }

  if (!input.skipRateLimit) {
    const verdict = checkWebhookRateLimit({
      source: input.source,
      tenant: input.tenant ?? null,
      ...(input.now === undefined ? {} : { now: input.now }),
    });
    if (!verdict.allowed) {
      return {
        status: 429,
        reason: "rate_limited",
        body: {
          accepted: false,
          reason: "rate_limited",
          limit: verdict.limit,
          window_seconds: Math.round((verdict.resetAt - (input.now ?? Date.now())) / 1000) || undefined,
          retry_after_seconds: verdict.retryAfterSeconds,
        },
        headers: {
          "Retry-After": String(verdict.retryAfterSeconds),
          "X-RateLimit-Limit": String(verdict.limit),
          "X-RateLimit-Remaining": "0",
        },
      };
    }
  }

  return null;
}
