/**
 * Reading a rotation without reading a secret. Server-only.
 *
 * An operator needs three answers during a rotation: which slots are filled,
 * whether two slots hold the same value by accident, and — when a caller says
 * "my signature is rejected" — which slot their sample actually matches. None of
 * those answers requires revealing a secret, so none of them do.
 *
 * A fingerprint is a truncated HMAC of a fixed domain string keyed by the
 * secret: stable enough to compare two slots, useless for forging anything.
 */
import { createHmac } from "crypto";

import {
  SECRET_GROUPS,
  WEBHOOK_SECRET_SLOTS,
  secretGroupById,
  type SecretGroupDefinition,
  type WebhookSecretSlot,
} from "./secret-slots";
import { signPayload } from "./verify.server";
import { signDelivery, ET_HEADERS } from "../integration/signature.server";

const FINGERPRINT_DOMAIN = "home-flow/webhook-secret-fingerprint/v1";

export function secretFingerprint(secret: string): string {
  return createHmac("sha256", secret).update(FINGERPRINT_DOMAIN).digest("hex").slice(0, 12);
}

export type SecretSlotStatus = {
  slot: WebhookSecretSlot;
  configured: boolean;
  /** Which variable supplied the value, so the operator edits the right one. */
  envVar: string | null;
  /** The variables checked for this slot, in order. */
  candidates: string[];
  /** Non-reversible identity of the value, for comparing slots. */
  fingerprint: string | null;
  /** True when the value came from a shared fallback rather than a per-source variable. */
  usingSharedFallback: boolean;
};

export type SecretGroupStatus = {
  id: string;
  label: string;
  direction: "inbound" | "outbound";
  slots: SecretSlotStatus[];
  activeCount: number;
  /** Slots holding the same value — a rotation that is not actually rotating. */
  duplicateSlots: WebhookSecretSlot[];
  verifiable: boolean;
};

function statusForGroup(
  group: SecretGroupDefinition,
  env: Record<string, string | undefined>,
): SecretGroupStatus {
  const slots: SecretSlotStatus[] = group.slots.map((definition) => {
    const envVar = definition.envVars.find((name) => (env[name] ?? "").trim().length > 0) ?? null;
    const raw = envVar ? (env[envVar] ?? "").split(",")[0]?.trim() : undefined;
    return {
      slot: definition.slot,
      configured: Boolean(raw),
      envVar,
      candidates: definition.envVars,
      fingerprint: raw ? secretFingerprint(raw) : null,
      usingSharedFallback: Boolean(envVar && definition.envVars.indexOf(envVar) > 0),
    };
  });

  const seen = new Map<string, WebhookSecretSlot[]>();
  for (const slot of slots) {
    if (!slot.fingerprint) continue;
    seen.set(slot.fingerprint, [...(seen.get(slot.fingerprint) ?? []), slot.slot]);
  }
  const duplicateSlots = [...seen.values()].filter((group_) => group_.length > 1).flat();

  return {
    id: group.id,
    label: group.label,
    direction: group.direction,
    slots,
    activeCount: slots.filter((slot) => slot.configured).length,
    duplicateSlots,
    verifiable: group.direction === "inbound",
  };
}

export function describeSecretGroups(
  env: Record<string, string | undefined> = process.env,
): SecretGroupStatus[] {
  return SECRET_GROUPS.map((group) => statusForGroup(group, env));
}

export type SampleVerification =
  | { ok: true; matchedSlot: WebhookSecretSlot; fingerprint: string }
  | { ok: false; reason: "unknown_group" | "not_verifiable" | "no_secrets_configured" | "no_matching_secret" };

/**
 * Check a sample the caller already signed. Home Flow never signs a sample the
 * operator supplies: that would hand out a valid signature for chosen bytes.
 */
export function verifySampleSignature(
  input: { groupId: string; rawBody: string; timestamp: string; deliveryId?: string; signature: string },
  env: Record<string, string | undefined> = process.env,
): SampleVerification {
  const group = secretGroupById(input.groupId);
  if (!group) return { ok: false, reason: "unknown_group" };
  if (group.direction !== "inbound") return { ok: false, reason: "not_verifiable" };

  const provided = input.signature.trim().replace(/^sha256=/, "").replace(/^v1=/, "");
  const atlas = group.id === "atlas:inbound";
  let anyConfigured = false;

  for (const slot of WEBHOOK_SECRET_SLOTS) {
    const definition = group.slots.find((candidate) => candidate.slot === slot);
    if (!definition) continue;
    const envVar = definition.envVars.find((name) => (env[name] ?? "").trim().length > 0);
    if (!envVar) continue;
    for (const part of (env[envVar] ?? "").split(",")) {
      const secret = part.trim();
      if (!secret) continue;
      anyConfigured = true;
      const expected = atlas
        ? signDelivery({
            secret,
            timestamp: input.timestamp,
            deliveryId: input.deliveryId ?? "",
            rawBody: input.rawBody,
          }).replace(/^v1=/, "")
        : signPayload(secret, input.timestamp, input.rawBody);
      if (expected === provided) {
        return { ok: true, matchedSlot: slot, fingerprint: secretFingerprint(secret) };
      }
    }
  }

  if (!anyConfigured) return { ok: false, reason: "no_secrets_configured" };
  return { ok: false, reason: "no_matching_secret" };
}

/** What a caller must send, so the panel can state it instead of implying it. */
export function signingInstructions(groupId: string): {
  scheme: string;
  signedMaterial: string;
  headers: string[];
} | null {
  const group = secretGroupById(groupId);
  if (!group) return null;
  if (group.id === "atlas:inbound") {
    return {
      scheme: "HMAC-SHA256, hex, prefixed v1=",
      signedMaterial: "<timestamp>.<delivery_id>.<raw body>",
      headers: [ET_HEADERS.timestamp, ET_HEADERS.deliveryId, ET_HEADERS.signature],
    };
  }
  return {
    scheme: "HMAC-SHA256, hex, optional sha256= prefix",
    signedMaterial: "<unix seconds>.<raw body>",
    headers: ["x-homeflow-timestamp", "x-homeflow-signature"],
  };
}
