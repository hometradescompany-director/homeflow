/**
 * Comparing an original delivery with a re-run of it. Pure, no I/O.
 *
 * A replay re-runs handling over the *stored* bytes, so the payload hash must
 * come out identical — if it ever does not, something rewrote history and the
 * operator needs to see that before anything else. Everything that legitimately
 * moves (processing state, detail, applied timestamp) is reported as a field
 * change so the diff reads as "same bytes, new outcome".
 */
export type ReceiptSnapshot = {
  payloadSha256: string;
  source: string;
  eventId: string;
  event: string;
  reference: string | null;
  correlationId: string | null;
  occurredAt: string;
  processingState: string;
  processingDetail: string | null;
  appliedAt: string | null;
};

export const DIFFED_ENVELOPE_FIELDS = [
  "source",
  "eventId",
  "event",
  "reference",
  "correlationId",
  "occurredAt",
  "processingState",
  "processingDetail",
  "appliedAt",
] as const;

export type EnvelopeFieldChange = {
  field: (typeof DIFFED_ENVELOPE_FIELDS)[number];
  before: string | null;
  after: string | null;
};

export type ReceiptDiff = {
  hashMatches: boolean;
  hashBefore: string;
  hashAfter: string;
  changed: EnvelopeFieldChange[];
  unchanged: (typeof DIFFED_ENVELOPE_FIELDS)[number][];
};

export function diffReceiptSnapshots(before: ReceiptSnapshot, after: ReceiptSnapshot): ReceiptDiff {
  const changed: EnvelopeFieldChange[] = [];
  const unchanged: (typeof DIFFED_ENVELOPE_FIELDS)[number][] = [];

  for (const field of DIFFED_ENVELOPE_FIELDS) {
    const left = before[field] ?? null;
    const right = after[field] ?? null;
    if (left === right) unchanged.push(field);
    else changed.push({ field, before: left, after: right });
  }

  return {
    hashMatches: before.payloadSha256 === after.payloadSha256,
    hashBefore: before.payloadSha256,
    hashAfter: after.payloadSha256,
    changed,
    unchanged,
  };
}
