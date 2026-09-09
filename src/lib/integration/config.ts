/**
 * Integration configuration, read as presence rather than value.
 *
 * Nothing here returns a secret. The health panel needs to know *whether* a
 * direction is configured; it must never be able to display what with.
 */
export const OUTBOUND_TRANSPORT = "atlas_webhook" as const;

export type IntegrationConfigState = {
  atlasEndpointConfigured: boolean;
  outboundSecretConfigured: boolean;
  inboundSecretConfigured: boolean;
  subjectMaskConfigured: boolean;
  replayToleranceSeconds: number;
};

export function atlasWebhookUrl(env: Record<string, string | undefined> = process.env): string | null {
  const raw = env["ATLAS_WEBHOOK_URL"];
  if (!raw || !/^https:\/\//i.test(raw.trim())) return null;
  return raw.trim();
}

export function outboundSecret(env: Record<string, string | undefined> = process.env): string | undefined {
  return env["HOMEFLOW_TO_ATLAS_WEBHOOK_SECRET"];
}

/** @deprecated presence only; verification uses `inboundAtlasSecrets`. */
export function inboundSecret(env: Record<string, string | undefined> = process.env): string | undefined {
  return env["ATLAS_TO_HOMEFLOW_WEBHOOK_SECRET"];
}
