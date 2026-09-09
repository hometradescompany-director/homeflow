import { Link } from "@tanstack/react-router";

/**
 * The whole hierarchy in one calm line: Home Flow is a world inside
 * something larger. Atlas Horizon is a statement of place, not a feature —
 * it is inert until Atlas is connected.
 */
export type CosmicTrail = {
  property?: string | null;
  room?: string | null;
  observation?: string | null;
  recommendation?: string | null;
};

export function CosmicBreadcrumb({ trail, className }: { trail: CosmicTrail; className?: string }) {
  const levels = [
    { label: "Home Flow World", tone: "text-foreground" as const },
    ...(trail.property ? [{ label: trail.property, tone: "text-foreground" as const }] : []),
    ...(trail.room ? [{ label: trail.room, tone: "text-foreground" as const }] : []),
    ...(trail.observation ? [{ label: trail.observation, tone: "text-muted-foreground" as const }] : []),
    ...(trail.recommendation ? [{ label: trail.recommendation, tone: "text-primary" as const }] : []),
  ];

  return (
    <nav aria-label="Where you are" className={className}>
      <div className="text-[0.7rem] uppercase tracking-[0.25em] text-muted-foreground/60">
        Atlas Horizon
      </div>
      <ol className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
        {levels.map((level, index) => (
          <li key={`${level.label}-${index}`} className="flex items-center gap-2">
            {index > 0 && <span aria-hidden className="text-muted-foreground/40">└</span>}
            {index === 0 ? (
              <Link to="/start" className={`${level.tone} hover:underline`}>
                {level.label}
              </Link>
            ) : (
              <span className={level.tone}>{level.label}</span>
            )}
          </li>
        ))}
      </ol>
    </nav>
  );
}
