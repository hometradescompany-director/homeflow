/**
 * Replay attempt history for the webhook boundary. In-memory, no I/O.
 *
 * Receipts record what arrived; attempts record what an operator did about it
 * afterwards. Keeping the attempt separate from the receipt preserves the
 * original outcome instead of overwriting it, which is exactly what the diff
 * viewer needs: one snapshot before the re-run, one after.
 */
import { diffReceiptSnapshots, type ReceiptDiff, type ReceiptSnapshot } from "./diff";

export type ReplayAttempt = {
  attemptId: string;
  receiptId: string;
  attemptedAt: string;
  attemptedBy: string | null;
  before: ReceiptSnapshot;
  after: ReceiptSnapshot;
  diff: ReceiptDiff;
};

const MAX_ATTEMPTS = 200;
let attempts: ReplayAttempt[] = [];
let sequence = 0;

export function recordReplayAttempt(input: {
  receiptId: string;
  attemptedBy?: string | null;
  before: ReceiptSnapshot;
  after: ReceiptSnapshot;
  at?: Date;
}): ReplayAttempt {
  sequence += 1;
  const attempt: ReplayAttempt = {
    attemptId: `${input.receiptId}#${sequence}`,
    receiptId: input.receiptId,
    attemptedAt: (input.at ?? new Date()).toISOString(),
    attemptedBy: input.attemptedBy ?? null,
    before: input.before,
    after: input.after,
    diff: diffReceiptSnapshots(input.before, input.after),
  };
  attempts = [attempt, ...attempts].slice(0, MAX_ATTEMPTS);
  return attempt;
}

export function listReplayAttempts(filter: { receiptId?: string; correlationId?: string } = {}): ReplayAttempt[] {
  return attempts.filter((attempt) => {
    if (filter.receiptId && attempt.receiptId !== filter.receiptId) return false;
    if (
      filter.correlationId &&
      attempt.before.correlationId !== filter.correlationId &&
      attempt.after.correlationId !== filter.correlationId
    ) {
      return false;
    }
    return true;
  });
}

export function resetReplayAttempts(): void {
  attempts = [];
  sequence = 0;
}
