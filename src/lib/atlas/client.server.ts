/**
 * The Atlas HTTP client. Server-only.
 *
 * Home Flow speaks only the three vendored contracts, and every request body
 * is built by an adapter before it arrives here — this file adds transport and
 * nothing else. Every call is bounded by a timeout, and a failure is returned
 * as a value rather than thrown into the walkthrough: Atlas being unreachable
 * must never stop a homeowner mid-demo.
 *
 * Atlas's gateway wraps every reply in `{ ok, request_id, data }` and every
 * refusal in `{ ok, request_id, refusal }`. Unwrapping happens here, once.
 */
import type { EntityRegistrationRequest, EntityRegistrationResult } from "@/contracts/atlas-entity/v1";
import type { EventIngestRequest } from "@/contracts/atlas-event/v1";
import type { KnowledgeRequest, KnowledgeResponse } from "@/contracts/atlas-knowledge/v1";

import { ATLAS_ENDPOINTS } from "./contracts";

const TIMEOUT_MS = 8000;

export type AtlasConfig = { baseUrl: string; token: string; clientId: string };

export function atlasConfig(): AtlasConfig | null {
  const baseUrl = process.env["ATLAS_BASE_URL"];
  const token = process.env["ATLAS_HOMEFLOW_TOKEN"];
  if (!baseUrl || !token) return null;
  return { baseUrl: baseUrl.replace(/\/$/, ""), token, clientId: process.env["ATLAS_CLIENT_ID"] ?? "home_flow" };
}

/** Sync is opt-in, so a project without Atlas configured behaves exactly as before. */
export function atlasSyncEnabled(): boolean {
  return process.env["ATLAS_SYNC_ENABLED"] === "true" && atlasConfig() !== null;
}

export type AtlasCallResult<T> =
  | { ok: true; data: T }
  | {
      ok: false;
      retryable: boolean;
      status: number | null;
      error: string;
      /** Atlas's own refusal stage: `input`, `privacy`, `authorization`, `internal`. */
      stage?: string | null;
    };

/** Atlas's gateway envelope. Home Flow reads it, and never assumes a bare body. */
type GatewayEnvelope<T> = {
  ok?: boolean;
  request_id?: string;
  data?: T;
  refusal?: { reason?: string; stage?: string; missing_capability?: string };
};

async function post<T>(path: string, body: unknown): Promise<AtlasCallResult<T>> {
  const config = atlasConfig();
  if (!config) return { ok: false, retryable: false, status: null, error: "Atlas is not configured" };

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const response = await fetch(`${config.baseUrl}${path}`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${config.token}`,
        "x-atlas-client": config.clientId,
      },
      body: JSON.stringify(body),
      signal: controller.signal,
    });

    const raw = await response.text().catch(() => "");
    let envelope: GatewayEnvelope<T> | null = null;
    try {
      envelope = raw ? (JSON.parse(raw) as GatewayEnvelope<T>) : null;
    } catch {
      envelope = null;
    }

    if (!response.ok || envelope?.ok === false) {
      const refusal = envelope?.refusal;
      return {
        ok: false,
        // 4xx other than 408/429 will never succeed on a retry; stop wasting attempts.
        retryable: response.status >= 500 || response.status === 408 || response.status === 429,
        status: response.status,
        error: `Atlas ${response.status}: ${refusal?.reason ?? raw.slice(0, 400) ?? response.statusText}`,
        stage: refusal?.stage ?? null,
      };
    }

    if (!envelope || envelope.data === undefined) {
      return {
        ok: false,
        retryable: false,
        status: response.status,
        error: "Atlas replied without a data envelope",
        stage: "contract",
      };
    }
    return { ok: true, data: envelope.data };
  } catch (cause) {
    const error = cause instanceof Error ? cause.message : "Atlas request failed";
    return { ok: false, retryable: true, status: null, error };
  } finally {
    clearTimeout(timer);
  }
}

/** atlas-entity/v1 — resolve-or-create one opaque identity. Idempotent in Atlas. */
export function registerEntity(request: EntityRegistrationRequest) {
  return post<EntityRegistrationResult>(ATLAS_ENDPOINTS.entities, request);
}

export type EventIngestResult = {
  contract: string;
  event_id: string;
  atlas_event_id: string;
  accepted: boolean;
  duplicate: boolean;
  note?: string;
};

/** atlas-event/v1 — one event per POST. Atlas de-duplicates on `event_id`. */
export function publishEvent(request: EventIngestRequest) {
  return post<EventIngestResult>(ATLAS_ENDPOINTS.events, request);
}

/** atlas-knowledge/v1 — a read. Shape in, governed knowledge out. */
export function askKnowledge(request: KnowledgeRequest) {
  return post<KnowledgeResponse>(ATLAS_ENDPOINTS.knowledge, request);
}
