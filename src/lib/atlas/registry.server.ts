/**
 * Entity registration. Server-only.
 *
 * Atlas must end up with exactly one identity per Home Flow record, however
 * many times registration is attempted. `atlas_entity_map` is the memory that
 * makes that true: the external reference is minted once, and a record that
 * already carries an Atlas id is never registered again.
 */
import type { SupabaseClient } from "@supabase/supabase-js";

import { HOMEFLOW_ENTITY_KIND, buildEntityRegistration } from "./adapters";
import { ATLAS_CONTRACTS } from "./contracts";
import { atlasSyncEnabled, registerEntity } from "./client.server";
import { classifyGuardProblems, guardDraft, guardEntityRequest } from "./guard";
import { atlasLog, reasonCodeMessage, type AtlasReasonCode } from "./log.server";
import { captureEntityRequest } from "./recorder.server";
import { optionalSubjectRef, scrubForAtlas, subjectRef } from "./subject-ref.server";


export type RegisterInput = {
  entityType: string;
  entityId: string;
  parentEntityType?: string | null;
  parentEntityId?: string | null;
  /** Non-identifying descriptors only; scrubbed again before sending. */
  attributes?: Record<string, unknown>;
  confidence: number;
  stewardshipBoundary?: string;
  observedAt?: string;
};

export type RegisterOutcome = {
  externalRef: string;
  atlasEntityId: string | null;
  status: "local" | "pending" | "synced" | "diverged" | "failed" | "unsupported";
  /** Plain local reason when Atlas cannot hold this kind. Never a retry hint. */
  reason?: string;
  /** The machine-readable why, for logs and for the walkthrough's own copy. */
  reasonCode?: AtlasReasonCode;
  /** True when re-attempting could ever help. `unsupported` is never retryable. */
  retryable?: boolean;
};

/**
 * Whether Atlas currently registers an identity for this Home Flow kind.
 *
 * `room_observation` is deliberately event-only until Atlas publishes a kind
 * for it, so a walkthrough must be able to ask this and carry on.
 */
export function atlasRegistersKind(entityType: string): boolean {
  return Boolean(HOMEFLOW_ENTITY_KIND[entityType]);
}

/** A thrown failure, read into the vocabulary the walkthrough reports. */
export function classifyRegistrationError(message: string): AtlasReasonCode {
  if (/abort|timed? ?out|timeout|ETIMEDOUT|deadline/i.test(message)) return "timeout";
  if (/schema|contract|column|invalid|shape|violates|adapter/i.test(message)) return "schema_mismatch";
  if (/not configured|unconfigured/i.test(message)) return "unconfigured";
  return "unknown";
}

/**
 * Registration that never interrupts a walkthrough.
 *
 * An unregisterable kind is answered locally — no network call, no queued
 * retry, no database write — because there is nothing Atlas could accept and
 * nothing a later attempt would change. Any other failure is reported as a
 * value, so the room reading, the observations and the pathways all stand.
 */
export async function ensureAtlasEntitySafely(
  client: SupabaseClient,
  input: RegisterInput,
): Promise<RegisterOutcome> {
  const externalRef = subjectRef(input.entityType, input.entityId);
  if (!atlasRegistersKind(input.entityType)) {
    atlasLog({
      level: "info",
      action: "entity.register",
      entityType: input.entityType,
      subjectRef: externalRef,
      reasonCode: "unsupported",
      detail: `Atlas registers no kind for "${input.entityType}"; it travels as an event only.`,
    });
    return {
      externalRef,
      atlasEntityId: null,
      status: "unsupported",
      retryable: false,
      reasonCode: "unsupported",
      reason: `Atlas has no entity kind for "${input.entityType}", so it stays a local record and travels as an event only.`,
    };
  }

  // The guard runs before any database write: an identifying attribute must
  // never reach a queued row, let alone the network.
  const draft = guardDraft("entity", input.attributes ?? {});
  if (!draft.ok) {
    const reasonCode = classifyGuardProblems(draft.problems);
    atlasLog({
      level: "warn",
      action: "entity.register",
      entityType: input.entityType,
      subjectRef: externalRef,
      reasonCode,
      problems: draft.problems,
    });
    return {
      externalRef,
      atlasEntityId: null,
      status: "failed",
      retryable: false,
      reasonCode,
      reason: `Not sent because ${reasonCodeMessage(reasonCode)}: ${draft.problems.join("; ")}`,
    };
  }

  try {
    return await ensureAtlasEntity(client, input);
  } catch (cause) {
    const message = cause instanceof Error ? cause.message : String(cause);
    const reasonCode = classifyRegistrationError(message);
    atlasLog({
      level: "warn",
      action: "entity.register",
      entityType: input.entityType,
      subjectRef: externalRef,
      reasonCode,
      detail: message,
    });
    return {
      externalRef,
      atlasEntityId: null,
      status: "failed",
      retryable: false,
      reasonCode,
      reason: `Atlas registration could not be recorded locally: ${message}`,
    };
  }
}

/** The map row is created before the call, so a crash mid-flight is recoverable. */
async function claimMapRow(client: SupabaseClient, input: RegisterInput) {
  const externalRef = subjectRef(input.entityType, input.entityId);
  const existing = await client
    .from("atlas_entity_map")
    .select("id, external_id, atlas_entity_id, sync_status, attempts")
    .eq("entity_type", input.entityType)
    .eq("entity_id", input.entityId)
    .maybeSingle();
  if (existing.error) throw new Error(`Could not read the Atlas map: ${existing.error.message}`);
  if (existing.data) return { row: existing.data, externalRef: existing.data.external_id as string };

  const inserted = await client
    .from("atlas_entity_map")
    .insert({
      entity_type: input.entityType,
      entity_id: input.entityId,
      external_id: externalRef,
      contract_version: ATLAS_CONTRACTS.entity,
      sync_status: atlasSyncEnabled() ? "pending" : "local",
    })
    .select("id, external_id, atlas_entity_id, sync_status, attempts")
    .maybeSingle();
  // A concurrent walk may have won the race; its row is just as good.
  if (inserted.error) {
    const retry = await client
      .from("atlas_entity_map")
      .select("id, external_id, atlas_entity_id, sync_status, attempts")
      .eq("entity_type", input.entityType)
      .eq("entity_id", input.entityId)
      .maybeSingle();
    if (!retry.data) throw new Error(`Could not record the Atlas map: ${inserted.error.message}`);
    return { row: retry.data, externalRef: retry.data.external_id as string };
  }
  return { row: inserted.data, externalRef };
}

export async function ensureAtlasEntity(
  client: SupabaseClient,
  input: RegisterInput,
): Promise<RegisterOutcome> {
  const { row, externalRef } = await claimMapRow(client, input);

  // Already has an identity: registering again would risk a second one.
  if (row?.atlas_entity_id) {
    return {
      externalRef,
      atlasEntityId: row.atlas_entity_id as string,
      status: (row.sync_status as RegisterOutcome["status"]) ?? "synced",
    };
  }
  if (!atlasSyncEnabled()) return { externalRef, atlasEntityId: null, status: "local" };

  // The wire request is built by the adapter, from the vendored contract.
  const built = buildEntityRegistration({
    entityType: input.entityType,
    externalId: externalRef,
    attributes: {
      ...((scrubForAtlas(input.attributes ?? {}) as Record<string, unknown>) ?? {}),
      // Home Flow's own descriptors. Atlas leaves metadata to the consumer, so
      // they travel as scalars rather than as invented envelope fields.
      confidence: input.confidence,
      stewardship_boundary: input.stewardshipBoundary ?? "home_flow",
      observed_at: input.observedAt ?? new Date().toISOString(),
      ...(input.parentEntityId
        ? {
            parent_ref: optionalSubjectRef(
              input.parentEntityType ?? "twin_element",
              input.parentEntityId,
            ),
          }
        : {}),
    },
  });

  if (!built.ok) {
    // Unrepresentable is not retryable. Park it and leave the local record alone.
    await client
      .from("atlas_entity_map")
      .update({
        sync_status: "failed",
        attempts: ((row?.attempts as number | undefined) ?? 0) + 1,
        last_error: `Refused by contract adapter: ${built.problems.join("; ")}`,
      })
      .eq("entity_type", input.entityType)
      .eq("entity_id", input.entityId);
    return {
      externalRef,
      atlasEntityId: null,
      status: "failed",
      reasonCode: "schema_mismatch",
      reason: `Refused by contract adapter: ${built.problems.join("; ")}`,
    };
  }

  // Last gate before the network, on the exact body that would be sent.
  const guarded = guardEntityRequest(built.request);
  if (!guarded.ok) {
    const reasonCode = classifyGuardProblems(guarded.problems);
    atlasLog({
      level: "warn",
      action: "entity.register",
      entityType: input.entityType,
      subjectRef: externalRef,
      reasonCode,
      problems: guarded.problems,
    });
    await client
      .from("atlas_entity_map")
      .update({
        sync_status: "failed",
        attempts: ((row?.attempts as number | undefined) ?? 0) + 1,
        last_error: `Refused by contract guard: ${guarded.problems.join("; ")}`,
      })
      .eq("entity_type", input.entityType)
      .eq("entity_id", input.entityId);
    return {
      externalRef,
      atlasEntityId: null,
      status: "failed",
      reasonCode,
      reason: `Not sent because ${reasonCodeMessage(reasonCode)}: ${guarded.problems.join("; ")}`,
    };
  }

  captureEntityRequest(built.request);
  const result = await registerEntity(built.request);

  const attempts = ((row?.attempts as number | undefined) ?? 0) + 1;
  if (!result.ok) {
    // Atlas answers a conflicting identity with 409: the same external identity
    // already belongs to a different Atlas kind. That is divergence, and only a
    // person may resolve it.
    const status = result.status === 409 ? "diverged" : result.retryable ? "pending" : "failed";
    await client
      .from("atlas_entity_map")
      .update({ sync_status: status, attempts, last_error: result.error })
      .eq("entity_type", input.entityType)
      .eq("entity_id", input.entityId);
    return { externalRef, atlasEntityId: null, status };
  }

  await client
    .from("atlas_entity_map")
    .update({
      atlas_entity_id: result.data.atlas_entity_id,
      sync_status: "synced",
      attempts,
      last_error: null,
    })
    .eq("entity_type", input.entityType)
    .eq("entity_id", input.entityId)
    // A concurrent registration may have already claimed an identity. Never
    // overwrite one: the first id Atlas issued is the one that is canonical.
    .is("atlas_entity_id", null);

  return { externalRef, atlasEntityId: result.data.atlas_entity_id, status: "synced" };
}
