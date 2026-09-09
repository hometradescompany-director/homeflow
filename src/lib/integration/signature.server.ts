/**
 * The directional signature contract. Server-only.
 *
 * Both sides sign the canonical raw bytes of the request, never a
 * re-serialised object: `timestamp + "." + delivery_id + "." + raw body`.
 * Two secrets, one per direction, so a leaked inbound secret cannot be used to
 * impersonate Home Flow to Atlas.
 */
import { createHmac, randomUUID, timingSafeEqual } from "crypto";

export const SIGNATURE_VERSION = "v1" as const;

export const ET_HEADERS = {
  deliveryId: "X-ET-Delivery-ID",
  timestamp: "X-ET-Timestamp",
  eventType: "X-ET-Event-Type",
  signatureVersion: "X-ET-Signature-Version",
  signature: "X-ET-Signature",
} as const;

export const DEFAULT_REPLAY_TOLERANCE_SECONDS = 300;

/** `ATLAS_WEBHOOK_REPLAY_TOLERANCE_SECONDS` overrides, within sane bounds. */
export function replayToleranceSeconds(env: Record<string, string | undefined> = process.env): number {
  const parsed = Number(env["ATLAS_WEBHOOK_REPLAY_TOLERANCE_SECONDS"]);
  if (!Number.isFinite(parsed) || parsed <= 0) return DEFAULT_REPLAY_TOLERANCE_SECONDS;
  return Math.min(Math.max(Math.floor(parsed), 30), 900);
}

export function signedMaterial(timestamp: string, deliveryId: string, rawBody: string): string {
  return `${timestamp}.${deliveryId}.${rawBody}`;
}

export function signDelivery(input: {
  secret: string;
  timestamp: string;
  deliveryId: string;
  rawBody: string;
}): string {
  const digest = createHmac("sha256", input.secret)
    .update(signedMaterial(input.timestamp, input.deliveryId, input.rawBody))
    .digest("hex");
  return `${SIGNATURE_VERSION}=${digest}`;
}

export function newDeliveryId(): string {
  return randomUUID();
}

export type SignatureFailure =
  | "secret_unconfigured"
  | "missing_headers"
  | "unsupported_signature_version"
  | "stale_timestamp"
  | "signature_mismatch"
  | "no_matching_secret";

export type SignatureCheck = { ok: true; deliveryId: string } | { ok: false; reason: SignatureFailure };

function constantTimeEquals(a: string, b: string): boolean {
  const left = Buffer.from(a, "utf8");
  const right = Buffer.from(b, "utf8");
  if (left.length !== right.length) return false;
  return timingSafeEqual(left, right);
}

/** Header names are case-insensitive on the wire; `Headers.get` handles that. */
export function verifyDelivery(input: {
  /** One secret, or every secret active during a rotation. */
  secret?: string | undefined;
  secrets?: string[] | undefined;
  headers: Headers;
  rawBody: string;
  now?: number;
  toleranceSeconds?: number;
}): SignatureCheck {
  const candidates = (input.secrets ?? (input.secret ? [input.secret] : [])).filter(Boolean);
  if (candidates.length === 0) return { ok: false, reason: "secret_unconfigured" };

  const deliveryId = input.headers.get(ET_HEADERS.deliveryId);
  const timestamp = input.headers.get(ET_HEADERS.timestamp);
  const signature = input.headers.get(ET_HEADERS.signature);
  if (!deliveryId || !timestamp || !signature) return { ok: false, reason: "missing_headers" };

  const version = input.headers.get(ET_HEADERS.signatureVersion) ?? SIGNATURE_VERSION;
  if (version !== SIGNATURE_VERSION) return { ok: false, reason: "unsupported_signature_version" };

  const sent = Number(timestamp);
  if (!Number.isFinite(sent)) return { ok: false, reason: "missing_headers" };
  const tolerance = input.toleranceSeconds ?? replayToleranceSeconds();
  const nowSeconds = Math.floor((input.now ?? Date.now()) / 1000);
  if (Math.abs(nowSeconds - sent) > tolerance) return { ok: false, reason: "stale_timestamp" };

  const matched = candidates.some((secret) =>
    constantTimeEquals(signature, signDelivery({ secret, timestamp, deliveryId, rawBody: input.rawBody })),
  );
  if (!matched) {
    return { ok: false, reason: candidates.length > 1 ? "no_matching_secret" : "signature_mismatch" };
  }

  return { ok: true, deliveryId };
}

/** 503 when Home Flow itself is unconfigured; 401 when the caller is at fault. */
export function statusForSignatureFailure(reason: SignatureFailure): number {
  return reason === "secret_unconfigured" ? 503 : 401;
}
