/**
 * Inbound webhook verification. Server-only.
 *
 * One signing secret, one scheme: HMAC-SHA256 over `<timestamp>.<raw body>`,
 * compared in constant time, with a replay window. The raw body is signed —
 * never a re-serialised object — so a caller and Home Flow always agree on
 * the exact bytes.
 */
import { createHmac, timingSafeEqual } from "crypto";

export type VerificationFailure =
  | "unconfigured"
  | "missing_signature"
  | "missing_timestamp"
  | "stale_timestamp"
  | "bad_signature"
  | "no_matching_secret";

export type VerificationResult =
  | { ok: true; source: string }
  | { ok: false; reason: VerificationFailure };

/** Header names, kept in one place so callers can be told what to send. */
export const SIGNATURE_HEADER = "x-homeflow-signature";
export const TIMESTAMP_HEADER = "x-homeflow-timestamp";

/** How far out of date a signed request may be, in seconds. */
export const REPLAY_WINDOW_SECONDS = 300;

export function signPayload(secret: string, timestamp: string, rawBody: string): string {
  return createHmac("sha256", secret).update(`${timestamp}.${rawBody}`).digest("hex");
}

function constantTimeEquals(a: string, b: string): boolean {
  const left = Buffer.from(a, "utf8");
  const right = Buffer.from(b, "utf8");
  if (left.length !== right.length) return false;
  return timingSafeEqual(left, right);
}

export function verifyWebhook(input: {
  /** One secret, or the set of secrets active during a rotation. */
  secret?: string | undefined;
  secrets?: string[] | undefined;
  source: string;
  rawBody: string;
  signature: string | null;
  timestamp: string | null;
  now?: number;
}): VerificationResult {
  const candidates = (input.secrets ?? (input.secret ? [input.secret] : [])).filter(Boolean);
  if (candidates.length === 0) return { ok: false, reason: "unconfigured" };
  if (!input.signature) return { ok: false, reason: "missing_signature" };
  if (!input.timestamp) return { ok: false, reason: "missing_timestamp" };

  const sent = Number(input.timestamp);
  if (!Number.isFinite(sent)) return { ok: false, reason: "missing_timestamp" };
  const nowSeconds = Math.floor((input.now ?? Date.now()) / 1000);
  if (Math.abs(nowSeconds - sent) > REPLAY_WINDOW_SECONDS) {
    return { ok: false, reason: "stale_timestamp" };
  }

  const provided = input.signature.replace(/^sha256=/, "");
  const matched = candidates.some((secret) =>
    constantTimeEquals(provided, signPayload(secret, input.timestamp!, input.rawBody)),
  );
  if (!matched) {
    // With a rotation in progress the distinction matters: "none of the active
    // secrets matched" tells the caller to check which secret it is signing with.
    return { ok: false, reason: candidates.length > 1 ? "no_matching_secret" : "bad_signature" };
  }

  return { ok: true, source: input.source };
}

/** Status codes chosen so a caller knows whether to fix or to retry. */
export function statusForFailure(reason: VerificationFailure): number {
  return reason === "unconfigured" ? 503 : 401;
}
