import { describe, expect, it } from "vitest";

import { createHmac } from "crypto";

import {
  describeSecretGroups,
  secretFingerprint,
  signingInstructions,
  verifySampleSignature,
} from "@/lib/webhooks/secrets-admin.server";
import { negotiateEnvelopeVersion, ENVELOPE_VERSION } from "@/lib/integration/envelope";

const env = {
  HOMEFLOW_WEBHOOK_SECRET_RENDER: "render-current",
  HOMEFLOW_WEBHOOK_SECRET_RENDER_NEXT: "render-next",
  HOMEFLOW_WEBHOOK_SECRET: "shared-legacy",
  ATLAS_TO_HOMEFLOW_WEBHOOK_SECRET: "atlas-current",
};

describe("secret rotation, described without revealing values", () => {
  it("names the slot, the variable and a one-way fingerprint", () => {
    const render = describeSecretGroups(env).find((group) => group.id === "vendor:render")!;
    expect(render.activeCount).toBe(2);
    const current = render.slots.find((slot) => slot.slot === "current")!;
    expect(current.envVar).toBe("HOMEFLOW_WEBHOOK_SECRET_RENDER");
    expect(current.fingerprint).toBe(secretFingerprint("render-current"));
    expect(current.fingerprint).not.toContain("render-current");
    const previous = render.slots.find((slot) => slot.slot === "previous")!;
    expect(previous.configured).toBe(false);

    // A source with no per-source variable still verifies via the shared secret.
    const supplier = describeSecretGroups(env).find((group) => group.id === "vendor:supplier")!;
    const supplierCurrent = supplier.slots.find((slot) => slot.slot === "current")!;
    expect(supplierCurrent.envVar).toBe("HOMEFLOW_WEBHOOK_SECRET");
    expect(supplierCurrent.usingSharedFallback).toBe(true);
  });

  it("flags two slots holding the same value", () => {
    const groups = describeSecretGroups({
      HOMEFLOW_WEBHOOK_SECRET_SUPPLIER: "same",
      HOMEFLOW_WEBHOOK_SECRET_SUPPLIER_NEXT: "same",
    });
    const supplier = groups.find((group) => group.id === "vendor:supplier")!;
    expect(supplier.duplicateSlots.sort()).toEqual(["current", "next"]);
  });

  it("reports no secrets when nothing is configured", () => {
    expect(
      verifySampleSignature(
        { groupId: "vendor:render", rawBody: "{}", timestamp: "1", signature: "abc" },
        {},
      ),
    ).toEqual({ ok: false, reason: "no_secrets_configured" });
  });

  it("refuses to check an outbound signing secret", () => {
    expect(
      verifySampleSignature(
        { groupId: "atlas:outbound", rawBody: "{}", timestamp: "1", signature: "abc" },
        env,
      ).ok,
    ).toBe(false);
  });

  it("names the slot a vendor sample matched", () => {
    const body = '{"event_id":"1"}';
    const timestamp = "1780000000";
    const signature = createHmac("sha256", "render-next").update(`${timestamp}.${body}`).digest("hex");
    expect(
      verifySampleSignature(
        { groupId: "vendor:render", rawBody: body, timestamp, signature: `sha256=${signature}` },
        env,
      ),
    ).toEqual({ ok: true, matchedSlot: "next", fingerprint: secretFingerprint("render-next") });
  });

  it("says plainly when no active secret matches", () => {
    expect(
      verifySampleSignature(
        { groupId: "vendor:render", rawBody: "{}", timestamp: "1780000000", signature: "deadbeef" },
        env,
      ),
    ).toEqual({ ok: false, reason: "no_matching_secret" });
  });

  it("matches an Atlas sample over timestamp.delivery.body", () => {
    const body = '{"event_id":"2"}';
    const timestamp = "1780000000";
    const deliveryId = "11111111-1111-4111-8111-111111111111";
    const digest = createHmac("sha256", "atlas-current")
      .update(`${timestamp}.${deliveryId}.${body}`)
      .digest("hex");
    const result = verifySampleSignature(
      { groupId: "atlas:inbound", rawBody: body, timestamp, deliveryId, signature: `v1=${digest}` },
      env,
    );
    expect(result).toEqual({ ok: true, matchedSlot: "current", fingerprint: secretFingerprint("atlas-current") });
  });

  it("states what a caller must sign", () => {
    expect(signingInstructions("atlas:inbound")?.signedMaterial).toBe("<timestamp>.<delivery_id>.<raw body>");
    expect(signingInstructions("vendor:supplier")?.signedMaterial).toBe("<unix seconds>.<raw body>");
  });
});

describe("envelope version negotiation", () => {
  it("accepts the supported version, with or without a v prefix", () => {
    expect(negotiateEnvelopeVersion(ENVELOPE_VERSION)).toEqual({ ok: true, version: ENVELOPE_VERSION });
    expect(negotiateEnvelopeVersion("v1")).toEqual({ ok: true, version: "1" });
  });

  it("refuses an unsupported version with the expected contract details", () => {
    const result = negotiateEnvelopeVersion("2");
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.reason).toBe("envelope_version_unsupported");
    expect(result.declared).toBe("2");
    expect(result.expected).toEqual({
      contract: "integration-envelope/v1",
      supported_versions: ["1"],
      version_field: "event_version",
      version_header: "X-ET-Envelope-Version",
    });
  });

  it("refuses a missing version distinctly", () => {
    const result = negotiateEnvelopeVersion(undefined);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.reason).toBe("envelope_version_missing");
    expect(result.declared).toBeNull();
  });
});
