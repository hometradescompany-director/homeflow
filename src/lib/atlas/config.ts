/**
 * Local Atlas boundary configuration.
 *
 * These are Home Flow's *own* policies, not Atlas claims. Nothing here changes
 * whether Home Flow talks to Atlas, what it sends, or how it retries — sync is
 * still governed solely by `ATLAS_SYNC_ENABLED` and the Atlas credentials.
 */

/** Home Flow's default trust window for its own copy of Atlas knowledge. */
export const DEFAULT_KNOWLEDGE_FRESHNESS_HOURS = 6;

/** Bounds keep a typo from either hammering Atlas or freezing stale guidance. */
export const MIN_KNOWLEDGE_FRESHNESS_HOURS = 0.25;
export const MAX_KNOWLEDGE_FRESHNESS_HOURS = 24 * 30;

/**
 * How long Home Flow trusts its cached copy of Atlas knowledge, in hours.
 *
 * Set `ATLAS_KNOWLEDGE_FRESHNESS_HOURS` to override. An unset, unparseable or
 * out-of-range value falls back to the six-hour default rather than guessing.
 */
export function knowledgeFreshnessHours(env: Record<string, string | undefined> = process.env): number {
  const raw = env["ATLAS_KNOWLEDGE_FRESHNESS_HOURS"];
  if (raw === undefined || raw === null || String(raw).trim() === "") {
    return DEFAULT_KNOWLEDGE_FRESHNESS_HOURS;
  }
  const parsed = Number(String(raw).trim());
  if (!Number.isFinite(parsed) || parsed <= 0) return DEFAULT_KNOWLEDGE_FRESHNESS_HOURS;
  if (parsed < MIN_KNOWLEDGE_FRESHNESS_HOURS) return MIN_KNOWLEDGE_FRESHNESS_HOURS;
  if (parsed > MAX_KNOWLEDGE_FRESHNESS_HOURS) return MAX_KNOWLEDGE_FRESHNESS_HOURS;
  return parsed;
}

/** The same policy in milliseconds, for cache expiry arithmetic. */
export function knowledgeFreshnessMs(env: Record<string, string | undefined> = process.env): number {
  return knowledgeFreshnessHours(env) * 60 * 60 * 1000;
}
