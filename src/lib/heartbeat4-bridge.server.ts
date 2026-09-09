/**
 * Heartbeat4 Atlas Bridge — versioned, transport-agnostic adapter.
 *
 * During development this runs on a local transport: records are appended
 * to Home Flow's own event log and marked `local`. Later the same interface
 * can ride an Atlas API, an event bus, database replication or file
 * exchange without touching application code.
 *
 * Home Flow does NOT implement an Atlas kernel here. It only describes its
 * own entities in a shape Atlas recognises, and records their sync state.
 */
import type { SupabaseClient } from "@supabase/supabase-js";

import { HEARTBEAT4_VERSION, type AtlasSyncStatus, type EntityType, type EventName } from "./heartbeat4";
import { atlasSyncEnabled } from "./atlas/client.server";
import { enqueue } from "./atlas/outbox.server";

export type AtlasRecord = {
  entityType: EntityType | string;
  entityId: string;
  propertyId: string;
  /** The parent's kind, when there is a parent. Defaults are not guessed downstream. */
  parentEntityType?: EntityType | string | null;
  parentId?: string | null;
  eventName: EventName | string;
  payload?: Record<string, unknown>;
  actorId?: string | null;
  confidence?: number;
};

export type AtlasTransport = {
  readonly name: string;
  readonly version: typeof HEARTBEAT4_VERSION;
  publish(records: AtlasRecord[]): Promise<{ accepted: number; status: AtlasSyncStatus }>;
};

/**
 * Local transport: the event log inside Home Flow is the development
 * stand-in for Atlas continuity. Nothing is lost when the real transport
 * is attached — these rows are the backlog to reconcile.
 */
export function createLocalTransport(client: SupabaseClient): AtlasTransport {
  return {
    name: "local-event-log",
    version: HEARTBEAT4_VERSION,
    async publish(records) {
      if (records.length === 0) return { accepted: 0, status: "local" };
      const rows = eventRows(records);
      const { error } = await client.from("property_events").insert(rows).select("id, occurred_at");
      if (error) throw new Error(`Heartbeat4 local publish failed: ${error.message}`);
      return { accepted: rows.length, status: "local" };
    },
  };
}

function eventRows(records: AtlasRecord[]) {
  return records.map((r) => ({
    property_id: r.propertyId,
    subject_entity_type: r.entityType,
    subject_entity_id: r.entityId,
    event_name: r.eventName,
    payload: { ...(r.payload ?? {}), heartbeat: HEARTBEAT4_VERSION, parent_id: r.parentId ?? null },
    actor_id: r.actorId ?? null,
    confidence: r.confidence ?? 1,
  }));
}

/**
 * Atlas transport: the local event log is still written first and is still
 * the source of truth. Delivery is queued against the same row ids, so a
 * failed or slow Atlas costs the homeowner nothing and loses nothing.
 */
export function createAtlasTransport(client: SupabaseClient): AtlasTransport {
  return {
    name: "atlas-outbox",
    version: HEARTBEAT4_VERSION,
    async publish(records) {
      if (records.length === 0) return { accepted: 0, status: "local" };
      const inserted = await client.from("property_events").insert(eventRows(records)).select("id, occurred_at");
      if (inserted.error) throw new Error(`Heartbeat4 local publish failed: ${inserted.error.message}`);

      const rows = (inserted.data ?? []) as { id: string; occurred_at: string }[];
      try {
        await enqueue(
          client,
          rows.map((row, index) => {
            const record = records[index]!;
            return {
              eventId: row.id,
              propertyId: record.propertyId,
              subjectEntityType: String(record.entityType),
              subjectEntityId: record.entityId,
              parentEntityId: record.parentId ?? null,
              parentEntityType:
                record.parentEntityType ??
                (record.parentId && record.parentId === record.propertyId ? "property" : null),
              eventName: String(record.eventName),
              payload: record.payload ?? {},
              occurredAt: row.occurred_at ?? new Date().toISOString(),
              confidence: record.confidence ?? 1,
            };
          }),
        );
      } catch {
        // The event is already recorded locally; queueing can be retried later.
        return { accepted: records.length, status: "local" };
      }
      return { accepted: records.length, status: "pending" };
    },
  };
}

export type AtlasBridge = {
  readonly version: typeof HEARTBEAT4_VERSION;
  readonly transport: string;
  record(record: AtlasRecord): Promise<void>;
  recordMany(records: AtlasRecord[]): Promise<void>;
};

export function createAtlasBridge(client: SupabaseClient, transport?: AtlasTransport): AtlasBridge {
  const active = transport ?? (atlasSyncEnabled() ? createAtlasTransport(client) : createLocalTransport(client));
  return {
    version: HEARTBEAT4_VERSION,
    transport: active.name,
    async record(record) {
      await active.publish([record]);
    },
    async recordMany(records) {
      await active.publish(records);
    },
  };
}