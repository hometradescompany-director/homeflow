/**
 * Rules for re-running a stored receipt. Pure, no I/O.
 *
 * A replay is an operator action, not a retry loop: it re-runs handling for a
 * receipt that was recorded but never applied, and only while the delivery is
 * young enough for the result to still be meaningful. Anything already applied
 * is refused outright — the receipt is the ledger, and the ledger is written
 * once.
 */
export const RECEIPT_REPLAY_WINDOW_HOURS = 24;

export type ReceiptReplayState = {
  processingState: string;
  appliedAt: string | null;
  receivedAt: string;
};

export type ReplayEligibility =
  | { ok: true }
  | { ok: false; reason: "already_applied" | "outside_replay_window" | "not_replayable" };

const REPLAYABLE_STATES = new Set(["received", "refused", "unmapped", "conflict", "accepted"]);

export function receiptReplayEligibility(
  receipt: ReceiptReplayState,
  options: { now?: number; windowHours?: number } = {},
): ReplayEligibility {
  if (receipt.appliedAt || receipt.processingState === "applied") {
    return { ok: false, reason: "already_applied" };
  }
  if (!REPLAYABLE_STATES.has(receipt.processingState)) {
    return { ok: false, reason: "not_replayable" };
  }

  const now = options.now ?? Date.now();
  const windowMs = (options.windowHours ?? RECEIPT_REPLAY_WINDOW_HOURS) * 60 * 60 * 1000;
  const received = Date.parse(receipt.receivedAt);
  if (!Number.isFinite(received) || now - received > windowMs) {
    return { ok: false, reason: "outside_replay_window" };
  }

  return { ok: true };
}
