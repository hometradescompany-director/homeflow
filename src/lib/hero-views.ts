/**
 * Hero previews are the same home, read from four vantage points.
 *
 * The anchored photo stays the truth about geometry; the view only decides
 * where the camera stands. A set is generated, the owner picks the one that
 * reads as their home, and that choice becomes an event on the property.
 */
export const HERO_VIEWS = [
  {
    id: "front",
    label: "Front",
    hint: "Street presence, entry, facade.",
    prompt:
      "Camera at the street, square onto the front of the home: entry, facade and roof line reading clearly, a hint of the front yard.",
  },
  {
    id: "left",
    label: "Left side",
    hint: "Three-quarter view from the left.",
    prompt:
      "Camera to the left of the home at a three-quarter angle: front and left elevation together, showing depth and roof form.",
  },
  {
    id: "right",
    label: "Right side",
    hint: "Three-quarter view from the right.",
    prompt:
      "Camera to the right of the home at a three-quarter angle: front and right elevation together, driveway or side access visible.",
  },
  {
    id: "backyard",
    label: "Backyard",
    hint: "Rear elevation and outdoor living.",
    prompt:
      "Camera in the backyard looking back at the home: rear elevation, outdoor living zone, lawn and boundary planting.",
  },
] as const;

export type HeroViewId = (typeof HERO_VIEWS)[number]["id"];

export const HERO_VIEW_IDS = HERO_VIEWS.map((view) => view.id) as unknown as [HeroViewId, ...HeroViewId[]];

export function heroViewOf(id: string | null | undefined) {
  return HERO_VIEWS.find((view) => view.id === id) ?? HERO_VIEWS[0];
}

/** Read the render bookkeeping we keep on an ai_render evidence record. */
export function readHeroMeta(metadata: unknown): { view: HeroViewId | null; selected: boolean } {
  if (!metadata || typeof metadata !== "object") return { view: null, selected: false };
  const raw = metadata as { hero_view?: unknown; hero_selected?: unknown };
  const view = HERO_VIEWS.find((entry) => entry.id === raw.hero_view)?.id ?? null;
  return { view, selected: raw.hero_selected === true };
}
