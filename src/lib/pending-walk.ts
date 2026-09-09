/**
 * The bridge between a guest walkthrough and an account.
 *
 * The property row is real from step one, so nothing is staged here except the
 * token that proves this browser started it. Session storage only — it dies
 * with the tab if the guest never signs in.
 */
const KEY = "homeflow.pending_walk";

export type PendingWalk = { guestToken: string; propertyId: string };

export function rememberPendingWalk(walk: PendingWalk) {
  if (typeof window === "undefined") return;
  try {
    window.sessionStorage.setItem(KEY, JSON.stringify(walk));
  } catch {
    // A browser refusing storage is not a reason to break the walk.
  }
}

export function readPendingWalk(): PendingWalk | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.sessionStorage.getItem(KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<PendingWalk>;
    if (typeof parsed.guestToken !== "string" || typeof parsed.propertyId !== "string") return null;
    return { guestToken: parsed.guestToken, propertyId: parsed.propertyId };
  } catch {
    return null;
  }
}

export function clearPendingWalk() {
  if (typeof window === "undefined") return;
  try {
    window.sessionStorage.removeItem(KEY);
  } catch {
    // Nothing to do.
  }
}
