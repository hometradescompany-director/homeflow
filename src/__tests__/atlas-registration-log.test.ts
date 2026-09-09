/**
 * Structured logging for room_observation registration failures: the reason
 * code and the local record id must be there so a failure can be traced, and
 * nothing may look like a queued retry or a remote send.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

import { atlasLog, atlasLogEntries, clearAtlasLog } from "@/lib/atlas/log.server";
import { buildDiagnosticsReport } from "@/lib/atlas/diagnostics";

describe("atlas boundary log", () => {
  beforeEach(() => clearAtlasLog());

  it("records the reason code and record id for a failed room_observation", () => {
    const spy = vi.spyOn(console, "info").mockImplementation(() => {});
    atlasLog({
      level: "info",
      action: "room_observation.register",
      entityType: "room_observation",
      subjectRef: "hf:masked:abc123",
      recordId: "11111111-1111-4111-8111-111111111111",
      reasonCode: "unsupported",
      detail: "Atlas has no kind for room_observation yet",
    });

    const [entry] = atlasLogEntries();
    expect(entry).toMatchObject({
      boundary: "atlas",
      action: "room_observation.register",
      recordId: "11111111-1111-4111-8111-111111111111",
      reasonCode: "unsupported",
    });
    const line = JSON.parse(spy.mock.calls[0]![0] as string) as Record<string, unknown>;
    expect(line["recordId"]).toBe("11111111-1111-4111-8111-111111111111");
    expect(line["retryable"]).toBeUndefined();
    expect(JSON.stringify(line)).not.toMatch(/retry|queued|scheduled/i);
    spy.mockRestore();
  });

  it("carries the failure into the diagnostics report by record id", () => {
    vi.spyOn(console, "info").mockImplementation(() => {});
    atlasLog({
      level: "info",
      action: "room_observation.register",
      entityType: "room_observation",
      recordId: "obs-9",
      reasonCode: "schema_mismatch",
      problems: ["payload.confidence: unexpected shape"],
    });
    const report = buildDiagnosticsReport({
      records: [
        {
          recordId: "obs-9",
          recordType: "room_observation",
          state: { status: "failed", reason: "shape rejected", reasonCode: "schema_mismatch" },
        },
      ],
      log: atlasLogEntries().map((entry) => ({ ...entry })),
    });
    expect(report.counts.fell_back).toBe(1);
    expect(report.forbidden_field_hits[0]?.record_id).toBe("obs-9");
    vi.restoreAllMocks();
  });
});
