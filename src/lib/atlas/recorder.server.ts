/**
 * The local event recorder. Server-only, in-process, never on the wire.
 *
 * Every request Home Flow builds for Atlas is captured here exactly as it
 * would be sent, so a walkthrough can be replayed and diffed against the
 * committed contract snapshot without ever enabling sync. This is a
 * development and verification instrument: it holds a bounded ring buffer in
 * memory, writes nothing to the database, and is inert unless switched on.
 */
import type { EntityRegistrationRequest } from "@/contracts/atlas-entity/v1";
import type { EventIngestRequest } from "@/contracts/atlas-event/v1";

import { describeShape } from "./shapes";

export type RecordedRequest = {
  kind: "entity" | "event";
  /** Home Flow's own name for what produced this, e.g. an event name. */
  label: string;
  capturedAt: string;
  request: EntityRegistrationRequest | EventIngestRequest;
};

const MAX_RECORDS = 200;
const buffer: RecordedRequest[] = [];
let forced = false;

/** Recording is opt-in: `ATLAS_RECORD_REQUESTS=true`, or a test switching it on. */
export function recorderEnabled(): boolean {
  return forced || process.env["ATLAS_RECORD_REQUESTS"] === "true";
}

export function startRecording(): void {
  forced = true;
}

export function stopRecording(): void {
  forced = false;
}

export function clearRecordings(): void {
  buffer.length = 0;
}

export function captureEntityRequest(request: EntityRegistrationRequest): void {
  if (!recorderEnabled()) return;
  push({ kind: "entity", label: request.external_type, capturedAt: new Date().toISOString(), request });
}

export function captureEventRequest(request: EventIngestRequest): void {
  if (!recorderEnabled()) return;
  push({ kind: "event", label: request.name, capturedAt: new Date().toISOString(), request });
}

function push(record: RecordedRequest): void {
  buffer.push(record);
  if (buffer.length > MAX_RECORDS) buffer.splice(0, buffer.length - MAX_RECORDS);
}

export function recordings(kind?: RecordedRequest["kind"]): RecordedRequest[] {
  return kind ? buffer.filter((record) => record.kind === kind) : [...buffer];
}

/** The replayable transcript: what was produced, in order, byte-for-byte. */
export function transcript(): string {
  return `${JSON.stringify(
    recordings().map(({ kind, label, request }) => ({ kind, label, request })),
    null,
    2,
  )}\n`;
}

export type ShapeDrift = {
  kind: RecordedRequest["kind"];
  label: string;
  /** Field paths present in the recording but absent from the snapshot. */
  added: string[];
  /** Field paths the snapshot expects but the recording did not produce. */
  missing: string[];
  /** Paths whose value type changed. */
  changed: { path: string; expected: string; actual: string }[];
};

/**
 * Diff what a walkthrough actually produced against the committed shapes.
 *
 * Only shapes are compared — field paths and value types — never the values
 * themselves, because the values are masked references and the whole point is
 * that they differ every run.
 */
export function diffAgainstShapes(
  snapshot: Record<string, Record<string, string>>,
): ShapeDrift[] {
  const drift: ShapeDrift[] = [];
  for (const record of recordings()) {
    const expected = snapshot[record.kind];
    if (!expected) continue;
    const actual = describeShape(record.request);
    const added = Object.keys(actual).filter((path) => !(path in expected));
    const missing = Object.keys(expected).filter((path) => !(path in actual));
    const changed = Object.keys(actual)
      .filter((path) => path in expected && expected[path] !== actual[path])
      .map((path) => ({ path, expected: expected[path]!, actual: actual[path]! }));
    if (added.length || missing.length || changed.length) {
      drift.push({ kind: record.kind, label: record.label, added, missing, changed });
    }
  }
  return drift;
}
