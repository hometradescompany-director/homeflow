/**
 * The shape of a rotation, named. Pure and value-free.
 *
 * A rotation has three slots — previous, current, next — because a caller
 * cannot swap its secret at the same microsecond we swap ours. This module says
 * which environment variable holds which slot for each signing relationship, so
 * an operator can see the rotation without ever seeing a secret.
 */
export const WEBHOOK_SECRET_SLOTS = ["current", "next", "previous"] as const;
export type WebhookSecretSlot = (typeof WEBHOOK_SECRET_SLOTS)[number];

export type SecretSlotDefinition = {
  slot: WebhookSecretSlot;
  /** The variable checked first for this slot, then the fallbacks in order. */
  envVars: string[];
};

export type SecretGroupDefinition = {
  /** Stable identifier used by the admin surface. */
  id: string;
  label: string;
  /** Which way the secret is used: verifying arrivals, or signing departures. */
  direction: "inbound" | "outbound";
  slots: SecretSlotDefinition[];
};

function vendorGroup(source: string): SecretGroupDefinition {
  const suffix = source.toUpperCase().replace(/[^A-Z0-9]/g, "_");
  return {
    id: `vendor:${source}`,
    label: `${source} webhooks`,
    direction: "inbound",
    slots: [
      {
        slot: "current",
        envVars: [`HOMEFLOW_WEBHOOK_SECRET_${suffix}`, "HOMEFLOW_WEBHOOK_SECRET"],
      },
      {
        slot: "next",
        envVars: [`HOMEFLOW_WEBHOOK_SECRET_${suffix}_NEXT`, "HOMEFLOW_WEBHOOK_SECRET_NEXT"],
      },
      {
        slot: "previous",
        envVars: [`HOMEFLOW_WEBHOOK_SECRET_${suffix}_PREVIOUS`, "HOMEFLOW_WEBHOOK_SECRET_PREVIOUS"],
      },
    ],
  };
}

export const SECRET_GROUPS: SecretGroupDefinition[] = [
  vendorGroup("render"),
  vendorGroup("supplier"),
  vendorGroup("scheduler"),
  {
    id: "atlas:inbound",
    label: "Atlas to Home Flow",
    direction: "inbound",
    slots: [
      { slot: "current", envVars: ["ATLAS_TO_HOMEFLOW_WEBHOOK_SECRET"] },
      { slot: "next", envVars: ["ATLAS_TO_HOMEFLOW_WEBHOOK_SECRET_NEXT"] },
      { slot: "previous", envVars: ["ATLAS_TO_HOMEFLOW_WEBHOOK_SECRET_PREVIOUS"] },
    ],
  },
  {
    id: "atlas:outbound",
    label: "Home Flow to Atlas",
    direction: "outbound",
    slots: [
      { slot: "current", envVars: ["HOMEFLOW_TO_ATLAS_WEBHOOK_SECRET"] },
      { slot: "next", envVars: ["HOMEFLOW_TO_ATLAS_WEBHOOK_SECRET_NEXT"] },
      { slot: "previous", envVars: [] },
    ],
  },
];

export function secretGroupById(id: string): SecretGroupDefinition | undefined {
  return SECRET_GROUPS.find((group) => group.id === id);
}

/** The verifiable groups: only an inbound secret can be checked against a sample. */
export function verifiableGroupIds(): string[] {
  return SECRET_GROUPS.filter((group) => group.direction === "inbound").map((group) => group.id);
}
