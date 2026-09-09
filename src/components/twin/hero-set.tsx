/**
 * The hero set: one anchored photo, four vantage points, one pick.
 *
 * Generation is sequential in the parent, so each tile reports its own state
 * and the owner can choose as soon as a frame lands.
 */
import { HERO_VIEWS, type HeroViewId } from "@/lib/hero-views";

export type HeroFrame = {
  status: "idle" | "pending" | "ready" | "failed";
  url?: string | null;
  evidenceId?: string;
  error?: string;
};

export type HeroFrames = Partial<Record<HeroViewId, HeroFrame>>;

export function HeroSet({
  frames,
  selectedEvidenceId,
  generating,
  picking,
  onGenerate,
  onPick,
}: {
  frames: HeroFrames;
  selectedEvidenceId: string | null;
  generating: boolean;
  picking: boolean;
  onGenerate: () => void;
  onPick: (evidenceId: string) => void;
}) {
  const ready = HERO_VIEWS.filter((view) => frames[view.id]?.status === "ready").length;

  return (
    <section className="rounded-lg border border-border bg-card p-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="font-serif text-lg tracking-tight">Hero previews</h2>
          <p className="text-xs text-muted-foreground">
            The same anchored home from four vantage points. Pick the one that reads as yours — it becomes this
            property&rsquo;s hero.
          </p>
        </div>
        <button
          type="button"
          onClick={onGenerate}
          disabled={generating}
          className="rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90 disabled:opacity-60"
        >
          {generating ? `Rendering… ${ready}/${HERO_VIEWS.length}` : "Generate hero previews"}
        </button>
      </div>

      <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {HERO_VIEWS.map((view) => {
          const frame = frames[view.id] ?? { status: "idle" as const };
          const chosen = Boolean(frame.evidenceId && frame.evidenceId === selectedEvidenceId);
          return (
            <figure
              key={view.id}
              className={`overflow-hidden rounded-md border ${
                chosen ? "border-primary ring-1 ring-primary/40" : "border-border"
              }`}
            >
              <div className="relative aspect-[4/3] bg-muted">
                {frame.url ? (
                  <img
                    src={frame.url}
                    alt={`${view.label} hero preview of this home`}
                    className="h-full w-full object-cover"
                    loading="lazy"
                  />
                ) : (
                  <div className="flex h-full w-full items-center justify-center px-3 text-center text-[11px] text-muted-foreground">
                    {frame.status === "pending"
                      ? "Rendering this view…"
                      : frame.status === "failed"
                        ? (frame.error ?? "This view didn’t come back.")
                        : view.hint}
                  </div>
                )}
                {chosen && (
                  <span className="absolute left-2 top-2 rounded bg-primary px-2 py-0.5 text-[10px] font-medium text-primary-foreground">
                    Hero
                  </span>
                )}
              </div>
              <figcaption className="flex items-center justify-between gap-2 px-3 py-2">
                <span className="text-xs font-medium">{view.label}</span>
                {frame.status === "ready" && frame.evidenceId && !chosen && (
                  <button
                    type="button"
                    onClick={() => onPick(frame.evidenceId!)}
                    disabled={picking}
                    className="rounded border border-border px-2 py-1 text-[11px] hover:border-primary/60 disabled:opacity-60"
                  >
                    Use this one
                  </button>
                )}
              </figcaption>
            </figure>
          );
        })}
      </div>
    </section>
  );
}
