/**
 * A record Atlas could not hold an identity for stays on this walkthrough.
 * This is the plain-language explanation shown against that one record — never
 * a retry prompt, because there is nothing queued to retry.
 */
export type AtlasRecordState = {
  status: string;
  reason: string | null;
  reasonCode?: string | null;
};

export const LOCAL_ONLY_REASON: Record<string, string> = {
  unsupported:
    "the wider knowledge base has no place to file this kind of note yet, so nothing is waiting to be retried",
  timeout: "the wider knowledge base did not answer in time, so the note stayed here",
  schema_mismatch:
    "the note did not match what the wider knowledge base accepts, so it was held back rather than sent",
  privacy: "sending it would have carried identifying detail, so it was held back",
  unconfigured: "the wider knowledge base is not connected on this walkthrough",
};

/** Null when the record is held or already away; a sentence otherwise. */
export function localOnlyNote(state: AtlasRecordState | null | undefined): string | null {
  if (!state || state.status === "synced" || state.status === "pending") return null;
  const explained = state.reasonCode ? LOCAL_ONLY_REASON[state.reasonCode] : undefined;
  if (explained) return `Kept as a local record only — ${explained}.`;
  return state.reason
    ? `Kept as a local record only — ${state.reason}`
    : "Kept as a local record only.";
}

export function LocalOnlyNote({ state }: { state: AtlasRecordState | null | undefined }) {
  const note = localOnlyNote(state);
  if (!note) return null;
  const detail = note
    .replace("Kept as a local record only — ", "")
    .replace("Kept as a local record only.", "Held on this walkthrough.");
  return (
    <p
      data-testid="local-only-note"
      data-reason-code={state?.reasonCode ?? "unknown"}
      className="mt-2 border-t border-border/60 pt-2 text-[11px] text-muted-foreground"
    >
      <span className="font-medium uppercase tracking-wide">Local only</span> — {detail}
    </p>
  );
}
