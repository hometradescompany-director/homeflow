/**
 * End to end at the surface: when Atlas cannot register a room observation,
 * the walkthrough must show that record's own plain reason, per record, with
 * no retry language anywhere near it.
 */
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { LocalOnlyNote, localOnlyNote } from "@/components/twin/local-only-note";
import { buildDiagnosticsReport } from "@/lib/atlas/diagnostics";

type Observation = { id: string; statement: string };

function ReadingObservations({
  observations,
  records,
  fallback,
}: {
  observations: Observation[];
  records: Record<string, { status: string; reason: string | null; reasonCode?: string | null }>;
  fallback: { status: string; reason: string | null; reasonCode?: string | null };
}) {
  return (
    <ul>
      {observations.map((observation) => (
        <li key={observation.id}>
          <p>{observation.statement}</p>
          <LocalOnlyNote state={records[observation.id] ?? fallback} />
        </li>
      ))}
    </ul>
  );
}

const OBSERVATIONS: Observation[] = [
  { id: "obs-1", statement: "The bench blocks the path to the back door." },
  { id: "obs-2", statement: "One window carries the whole room's daylight." },
  { id: "obs-3", statement: "Cabinet doors show water damage at the sink." },
];

describe("walkthrough room_observation fallback", () => {
  it("shows one reason per record, matching that record's reason code", () => {
    render(
      <ReadingObservations
        observations={OBSERVATIONS}
        records={{
          "obs-1": { status: "failed", reason: "unsupported kind", reasonCode: "unsupported" },
          "obs-2": { status: "failed", reason: "timed out", reasonCode: "timeout" },
          "obs-3": { status: "synced", reason: null, reasonCode: null },
        }}
        fallback={{ status: "synced", reason: null }}
      />,
    );

    const notes = screen.getAllByTestId("local-only-note");
    expect(notes).toHaveLength(2);
    expect(notes.map((node) => node.getAttribute("data-reason-code"))).toEqual([
      "unsupported",
      "timeout",
    ]);
    expect(notes[0]!.textContent).toContain("no place to file this kind of note yet");
    expect(notes[1]!.textContent).toContain("did not answer in time");
    for (const note of notes) {
      expect(note.textContent?.toLowerCase()).not.toContain("retry");
      expect(note.textContent?.toLowerCase()).not.toContain("try again");
    }
  });

  it("falls back to the shared reason when a record has no outcome of its own", () => {
    render(
      <ReadingObservations
        observations={OBSERVATIONS}
        records={{}}
        fallback={{ status: "failed", reason: "shape rejected", reasonCode: "schema_mismatch" }}
      />,
    );
    expect(screen.getAllByTestId("local-only-note")).toHaveLength(3);
  });

  it("says nothing when every record was accepted or is held", () => {
    render(
      <ReadingObservations
        observations={OBSERVATIONS}
        records={{}}
        fallback={{ status: "pending", reason: null }}
      />,
    );
    expect(screen.queryByTestId("local-only-note")).toBeNull();
    expect(localOnlyNote({ status: "synced", reason: null })).toBeNull();
  });

  it("exports the same fallbacks and filter hits as a diagnostics report", () => {
    const report = buildDiagnosticsReport({
      records: [
        {
          recordId: "obs-1",
          recordType: "room_observation",
          label: OBSERVATIONS[0]!.statement,
          state: { status: "failed", reason: "unsupported kind", reasonCode: "unsupported" },
        },
        {
          recordId: "obs-2",
          recordType: "room_observation",
          state: { status: "synced", reason: null },
        },
      ],
      log: [
        {
          at: "2026-08-28T00:00:00.000Z",
          level: "warn",
          action: "entity.register",
          entityType: "room_observation",
          recordId: "obs-1",
          reasonCode: "privacy",
          problems: ["attributes.address: looks identifying"],
        },
        { at: "2026-08-28T00:00:01.000Z", level: "info", action: "event.publish" },
      ],
    });

    expect(report.counts).toEqual({ records: 2, fell_back: 1, forbidden_field_hits: 1 });
    expect(report.fallbacks[0]).toMatchObject({
      record_id: "obs-1",
      reason_code: "unsupported",
      reason: "unsupported kind",
    });
    expect(report.forbidden_field_hits[0]).toMatchObject({
      record_id: "obs-1",
      reason_code: "privacy",
      problems: ["attributes.address: looks identifying"],
    });
    expect(report.atlas_sync_enabled).toBe(false);
    expect(JSON.stringify(report)).not.toContain("Street");
  });
});
