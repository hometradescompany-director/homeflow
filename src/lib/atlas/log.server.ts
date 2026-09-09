/**
 * Structured local logging for the Atlas boundary. Server-only.
 *
 * One line, one JSON object, so a walkthrough that could not reach Atlas
 * leaves a readable trail without anyone attaching a debugger. Nothing
 * identifying is ever logged: subjects arrive here already masked, and the
 * detail field carries reasons, not addresses.
 */
export type AtlasLogLevel = "info" | "warn";

export type AtlasReasonCode =
  | "unsupported"
  | "timeout"
  | "schema_mismatch"
  | "privacy"
  | "conflict"
  | "unconfigured"
  | "rejected"
  | "unknown";

export type AtlasLogEntry = {
  at: string;
  level: AtlasLogLevel;
  boundary: "atlas";
  /** What was being attempted, e.g. `entity.register`. */
  action: string;
  /** Home Flow's own entity type, never an id. */
  entityType?: string;
  /** The already-masked reference, when there is one. */
  subjectRef?: string | null;
  /** Home Flow's own local row id, so a failure can be traced to one record. */
  recordId?: string | null;
  reasonCode?: AtlasReasonCode;
  detail?: string;
  problems?: string[];
};

const MAX_ENTRIES = 200;
const entries: AtlasLogEntry[] = [];

/** Kept in memory too, so tests can assert what was reported and why. */
export function atlasLogEntries(): AtlasLogEntry[] {
  return [...entries];
}

export function clearAtlasLog(): void {
  entries.length = 0;
}

export function atlasLog(entry: Omit<AtlasLogEntry, "at" | "boundary">): AtlasLogEntry {
  const full: AtlasLogEntry = { at: new Date().toISOString(), boundary: "atlas", ...entry };
  entries.push(full);
  if (entries.length > MAX_ENTRIES) entries.splice(0, entries.length - MAX_ENTRIES);
  const line = JSON.stringify(full);
  if (full.level === "warn") console.warn(line);
  else console.info(line);
  return full;
}

/** Plain language for a homeowner-facing surface. No jargon, no retry prompt. */
export function reasonCodeMessage(code: AtlasReasonCode): string {
  switch (code) {
    case "unsupported":
      return "the wider knowledge base has no place to file this kind of record yet";
    case "timeout":
      return "the wider knowledge base did not answer in time";
    case "schema_mismatch":
      return "this record does not match the shape the wider knowledge base accepts";
    case "privacy":
      return "sending it would have carried details that should stay private";
    case "conflict":
      return "the wider knowledge base already holds a different record under this identity";
    case "unconfigured":
      return "the wider knowledge base is not connected yet";
    case "rejected":
      return "the wider knowledge base declined the record";
    default:
      return "the wider knowledge base could not take it just now";
  }
}
