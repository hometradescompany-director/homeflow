/**
 * Diagnostics report for one walkthrough.
 *
 * Pure and shared by client and server: it takes the per-record Atlas outcomes
 * the walkthrough already holds plus the structured boundary log, and reduces
 * them to a JSON document a developer can read or attach to a bug report.
 *
 * It carries reasons and record ids, never addresses, photos, or people.
 */
export type DiagnosticRecordState = {
  status: string;
  reason: string | null;
  reasonCode?: string | null;
};

export type DiagnosticRecord = {
  recordId: string;
  recordType: string;
  label?: string | null;
  state: DiagnosticRecordState;
};

export type DiagnosticLogEntry = {
  at: string;
  level: string;
  action: string;
  entityType?: string;
  subjectRef?: string | null;
  recordId?: string | null;
  reasonCode?: string;
  detail?: string;
  problems?: string[];
};

export type DiagnosticsReport = {
  report_version: "homeflow-diagnostics/v1";
  generated_at: string;
  atlas_sync_enabled: boolean;
  counts: { records: number; fell_back: number; forbidden_field_hits: number };
  fallbacks: {
    record_id: string;
    record_type: string;
    label: string | null;
    status: string;
    reason_code: string | null;
    reason: string | null;
  }[];
  forbidden_field_hits: {
    at: string;
    action: string;
    entity_type: string | null;
    record_id: string | null;
    reason_code: string | null;
    problems: string[];
  }[];
  log: DiagnosticLogEntry[];
};

const FELL_BACK = (state: DiagnosticRecordState) =>
  state.status !== "synced" && state.status !== "pending";

/** A filter hit is a guard rejection: privacy or shape, with the field paths. */
const IS_FILTER_HIT = (entry: DiagnosticLogEntry) =>
  (entry.problems?.length ?? 0) > 0 ||
  entry.reasonCode === "privacy" ||
  entry.reasonCode === "schema_mismatch";

export function buildDiagnosticsReport(input: {
  records: DiagnosticRecord[];
  log: DiagnosticLogEntry[];
  atlasSyncEnabled?: boolean;
  generatedAt?: string;
}): DiagnosticsReport {
  const fallbacks = input.records.filter((record) => FELL_BACK(record.state));
  const hits = input.log.filter(IS_FILTER_HIT);
  return {
    report_version: "homeflow-diagnostics/v1",
    generated_at: input.generatedAt ?? new Date().toISOString(),
    atlas_sync_enabled: input.atlasSyncEnabled ?? false,
    counts: {
      records: input.records.length,
      fell_back: fallbacks.length,
      forbidden_field_hits: hits.length,
    },
    fallbacks: fallbacks.map((record) => ({
      record_id: record.recordId,
      record_type: record.recordType,
      label: record.label ?? null,
      status: record.state.status,
      reason_code: record.state.reasonCode ?? null,
      reason: record.state.reason,
    })),
    forbidden_field_hits: hits.map((entry) => ({
      at: entry.at,
      action: entry.action,
      entity_type: entry.entityType ?? null,
      record_id: entry.recordId ?? null,
      reason_code: entry.reasonCode ?? null,
      problems: entry.problems ?? [],
    })),
    log: input.log,
  };
}

export function diagnosticsFileName(now = new Date()): string {
  return `homeflow-diagnostics-${now.toISOString().replace(/[:.]/g, "-")}.json`;
}
