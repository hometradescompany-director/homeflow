/**
 * Active signing secrets, so a secret can be rotated without an outage.
 *
 * A rotation is a period, not an instant: for a while two secrets are both
 * legitimate, because the caller cannot swap theirs at the same microsecond we
 * swap ours. Verification therefore accepts a small set of *active* secrets and
 * says plainly when none of them matched.
 *
 * Pure and value-free: this module returns secrets to the verifier that needs
 * them and nothing else. Never log or return these to a user surface.
 */
export const WEBHOOK_SOURCES = ["render", "supplier", "scheduler"] as const;
export type WebhookSecretSource = (typeof WEBHOOK_SOURCES)[number];

/** At most this many secrets may be active at once — a rotation, not a keyring. */
export const MAX_ACTIVE_SECRETS = 4;

/**
 * Collect the distinct, non-empty secrets named by `names`, in order of
 * preference. A single variable may itself hold several comma-separated values,
 * which is how a rotation is expressed when only one name is available.
 */
export function activeSecretsFrom(
  names: string[],
  env: Record<string, string | undefined> = process.env,
): string[] {
  const found: string[] = [];
  for (const name of names) {
    const raw = env[name];
    if (!raw) continue;
    for (const candidate of raw.split(",")) {
      const secret = candidate.trim();
      if (!secret || found.includes(secret)) continue;
      found.push(secret);
      if (found.length >= MAX_ACTIVE_SECRETS) return found;
    }
  }
  return found;
}

/**
 * Vendor webhook secrets for one source.
 *
 * A per-source secret is preferred, so a leaked render key cannot impersonate
 * the supplier feed; the shared secret remains valid so nothing breaks before
 * the split is done. `_NEXT` and `_PREVIOUS` carry a rotation in either
 * direction.
 */
export function webhookSecretsForSource(
  source: string,
  env: Record<string, string | undefined> = process.env,
): string[] {
  const suffix = source.toUpperCase().replace(/[^A-Z0-9]/g, "_");
  return activeSecretsFrom(
    [
      `HOMEFLOW_WEBHOOK_SECRET_${suffix}`,
      `HOMEFLOW_WEBHOOK_SECRET_${suffix}_NEXT`,
      `HOMEFLOW_WEBHOOK_SECRET_${suffix}_PREVIOUS`,
      "HOMEFLOW_WEBHOOK_SECRET",
      "HOMEFLOW_WEBHOOK_SECRET_NEXT",
      "HOMEFLOW_WEBHOOK_SECRET_PREVIOUS",
    ],
    env,
  );
}

/** Secrets Home Flow will accept from Atlas, oldest rotation last. */
export function inboundAtlasSecrets(env: Record<string, string | undefined> = process.env): string[] {
  return activeSecretsFrom(
    [
      "ATLAS_TO_HOMEFLOW_WEBHOOK_SECRET",
      "ATLAS_TO_HOMEFLOW_WEBHOOK_SECRET_NEXT",
      "ATLAS_TO_HOMEFLOW_WEBHOOK_SECRET_PREVIOUS",
    ],
    env,
  );
}

/**
 * The secret Home Flow signs *with*. Signing has exactly one answer: during a
 * rotation Atlas accepts both, so Home Flow keeps signing with the first.
 */
export function outboundAtlasSigningSecret(
  env: Record<string, string | undefined> = process.env,
): string | undefined {
  return activeSecretsFrom(
    ["HOMEFLOW_TO_ATLAS_WEBHOOK_SECRET", "HOMEFLOW_TO_ATLAS_WEBHOOK_SECRET_NEXT"],
    env,
  )[0];
}
