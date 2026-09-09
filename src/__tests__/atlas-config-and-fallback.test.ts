/**
 * Local Atlas policy: cache freshness horizon, and the walkthrough's graceful
 * fallback when Atlas cannot hold a `room_observation` identity.
 *
 * Both are Home Flow's own concerns. Neither may change remote sync behaviour.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  DEFAULT_KNOWLEDGE_FRESHNESS_HOURS,
  MAX_KNOWLEDGE_FRESHNESS_HOURS,
  MIN_KNOWLEDGE_FRESHNESS_HOURS,
  knowledgeFreshnessHours,
  knowledgeFreshnessMs,
} from "@/lib/atlas/config";

describe("knowledge cache freshness horizon", () => {
  it("defaults to six hours", () => {
    expect(knowledgeFreshnessHours({})).toBe(DEFAULT_KNOWLEDGE_FRESHNESS_HOURS);
    expect(knowledgeFreshnessMs({})).toBe(6 * 60 * 60 * 1000);
  });

  it("honours a configured horizon", () => {
    expect(knowledgeFreshnessHours({ ATLAS_KNOWLEDGE_FRESHNESS_HOURS: "1.5" })).toBe(1.5);
    expect(knowledgeFreshnessMs({ ATLAS_KNOWLEDGE_FRESHNESS_HOURS: "2" })).toBe(2 * 60 * 60 * 1000);
  });

  it("falls back to the default on nonsense rather than guessing", () => {
    for (const raw of ["", "   ", "soon", "0", "-4", "NaN"]) {
      expect(knowledgeFreshnessHours({ ATLAS_KNOWLEDGE_FRESHNESS_HOURS: raw })).toBe(
        DEFAULT_KNOWLEDGE_FRESHNESS_HOURS,
      );
    }
  });

  it("clamps to a sane range", () => {
    expect(knowledgeFreshnessHours({ ATLAS_KNOWLEDGE_FRESHNESS_HOURS: "0.001" })).toBe(
      MIN_KNOWLEDGE_FRESHNESS_HOURS,
    );
    expect(knowledgeFreshnessHours({ ATLAS_KNOWLEDGE_FRESHNESS_HOURS: "99999" })).toBe(
      MAX_KNOWLEDGE_FRESHNESS_HOURS,
    );
  });

  it("does not enable or alter sync", async () => {
    vi.resetModules();
    process.env["ATLAS_KNOWLEDGE_FRESHNESS_HOURS"] = "72";
    delete process.env["ATLAS_SYNC_ENABLED"];
    const { atlasSyncEnabled } = await import("@/lib/atlas/client.server");
    expect(atlasSyncEnabled()).toBe(false);
    delete process.env["ATLAS_KNOWLEDGE_FRESHNESS_HOURS"];
  });
});

describe("graceful fallback when Atlas cannot register room_observation", () => {
  beforeEach(() => {
    vi.resetModules();
    process.env["HOMEFLOW_SUBJECT_HMAC_SECRET"] = "test-subject-secret-value";
    process.env["ATLAS_SYNC_ENABLED"] = "false";
  });

  it("reports unsupported with a plain reason and touches nothing", async () => {
    const calls: string[] = [];
    const client = {
      from(table: string) {
        calls.push(table);
        throw new Error("the database must not be touched for an unsupported kind");
      },
    };
    const { ensureAtlasEntitySafely, atlasRegistersKind } = await import("@/lib/atlas/registry.server");
    expect(atlasRegistersKind("room_observation")).toBe(false);

    const outcome = await ensureAtlasEntitySafely(client as never, {
      entityType: "room_observation",
      entityId: "9f8e7d6c-5b4a-4392-8271-605f4e3d2c1b",
      parentEntityType: "twin_element",
      parentEntityId: "1a2b3c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d",
      confidence: 0.6,
    });

    expect(outcome.status).toBe("unsupported");
    expect(outcome.retryable).toBe(false);
    expect(outcome.atlasEntityId).toBeNull();
    expect(outcome.reason).toMatch(/no entity kind for "room_observation"/);
    expect(outcome.externalRef).toMatch(/^hf_room_observation_[0-9a-f]{32}$/);
    expect(calls).toEqual([]);
  });

  it("turns a thrown registration failure into a value, never an interruption", async () => {
    const client = {
      from() {
        throw new Error("map table unreachable");
      },
    };
    const { ensureAtlasEntitySafely } = await import("@/lib/atlas/registry.server");
    const outcome = await ensureAtlasEntitySafely(client as never, {
      entityType: "twin_element",
      entityId: "1a2b3c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d",
      confidence: 0.85,
    });
    expect(outcome.status).toBe("failed");
    expect(outcome.retryable).toBe(false);
    expect(outcome.reason).toContain("map table unreachable");
  });
});
