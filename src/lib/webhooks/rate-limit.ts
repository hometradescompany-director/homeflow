/**
 * Per-source and per-tenant rate limiting for inbound vendor webhooks.
 *
 * A vendor that floods one source must not be able to starve the others, and a
 * single tenant inside a source must not be able to starve its neighbours. So
 * the counter is keyed by `source:tenant` and each source carries its own
 * allowance. The window is fixed and in memory: this is a boundary guard for
 * the worker handling the burst right now, not an accounting ledger — the
 * durable record of what arrived is still `webhook_receipts`.
 */
import { WEBHOOK_SOURCES, type WebhookSource } from "./payloads";

export type RateLimitRule = { limit: number; windowSeconds: number };

/** Allowances per source. Tuned for redelivery storms, not for throughput. */
export const WEBHOOK_RATE_LIMITS: Record<WebhookSource, RateLimitRule> = {
  render: { limit: 120, windowSeconds: 60 },
  supplier: { limit: 60, windowSeconds: 60 },
  scheduler: { limit: 60, windowSeconds: 60 },
};

/** Tenant used when a caller sends no tenant header. */
export const DEFAULT_WEBHOOK_TENANT = "default";

export const TENANT_HEADER = "x-homeflow-tenant";

export type RateLimitVerdict = {
  allowed: boolean;
  key: string;
  source: WebhookSource;
  tenant: string;
  limit: number;
  remaining: number;
  retryAfterSeconds: number;
  resetAt: number;
};

type Window = { count: number; startedAt: number };

const windows = new Map<string, Window>();
const hits = new Map<string, number>();

/** Normalise a caller-supplied tenant into a short, safe key segment. */
export function normaliseTenant(raw: string | null | undefined): string {
  const trimmed = (raw ?? "").trim().toLowerCase();
  if (!trimmed) return DEFAULT_WEBHOOK_TENANT;
  const safe = trimmed.replace(/[^a-z0-9_.:-]/g, "-").slice(0, 64);
  return safe || DEFAULT_WEBHOOK_TENANT;
}

export function rateLimitKey(source: WebhookSource, tenant: string): string {
  return `${source}:${normaliseTenant(tenant)}`;
}

export function ruleForSource(source: WebhookSource): RateLimitRule {
  return WEBHOOK_RATE_LIMITS[source];
}

/**
 * Consume one unit of allowance. Called before the body is read, so a caller
 * over its limit costs the boundary nothing but a header read.
 */
export function checkWebhookRateLimit(input: {
  source: WebhookSource;
  tenant?: string | null;
  now?: number;
  rule?: RateLimitRule;
}): RateLimitVerdict {
  const tenant = normaliseTenant(input.tenant);
  const rule = input.rule ?? ruleForSource(input.source);
  const now = input.now ?? Date.now();
  const key = rateLimitKey(input.source, tenant);
  const windowMs = rule.windowSeconds * 1000;

  const current = windows.get(key);
  const window =
    !current || now - current.startedAt >= windowMs ? { count: 0, startedAt: now } : current;

  const resetAt = window.startedAt + windowMs;
  if (window.count >= rule.limit) {
    windows.set(key, window);
    hits.set(key, (hits.get(key) ?? 0) + 1);
    return {
      allowed: false,
      key,
      source: input.source,
      tenant,
      limit: rule.limit,
      remaining: 0,
      retryAfterSeconds: Math.max(1, Math.ceil((resetAt - now) / 1000)),
      resetAt,
    };
  }

  window.count += 1;
  windows.set(key, window);
  return {
    allowed: true,
    key,
    source: input.source,
    tenant,
    limit: rule.limit,
    remaining: Math.max(0, rule.limit - window.count),
    retryAfterSeconds: 0,
    resetAt,
  };
}

export type RateLimitSnapshot = {
  rules: Record<string, RateLimitRule>;
  totalHits: number;
  hitsByKey: Record<string, number>;
  hitsBySource: Record<string, number>;
  hitsByTenant: Record<string, number>;
};

/** Rate-limit hit counts for the metrics dashboard. */
export function rateLimitSnapshot(): RateLimitSnapshot {
  const hitsByKey: Record<string, number> = {};
  const hitsBySource: Record<string, number> = {};
  const hitsByTenant: Record<string, number> = {};
  let totalHits = 0;

  for (const [key, count] of hits.entries()) {
    hitsByKey[key] = count;
    totalHits += count;
    const separator = key.indexOf(":");
    const source = separator === -1 ? key : key.slice(0, separator);
    const tenant = separator === -1 ? DEFAULT_WEBHOOK_TENANT : key.slice(separator + 1);
    hitsBySource[source] = (hitsBySource[source] ?? 0) + count;
    hitsByTenant[tenant] = (hitsByTenant[tenant] ?? 0) + count;
  }

  return {
    rules: Object.fromEntries(WEBHOOK_SOURCES.map((source) => [source, WEBHOOK_RATE_LIMITS[source]])),
    totalHits,
    hitsByKey,
    hitsBySource,
    hitsByTenant,
  };
}

/** Test and operator seam: forget every window and hit count. */
export function resetWebhookRateLimits(): void {
  windows.clear();
  hits.clear();
}
