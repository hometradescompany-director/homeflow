/**
 * Which part of a client photo anchors the render.
 *
 * The photo is evidence; the anchor is the owner telling us *what in it is
 * true* — the roof line, the facade, the window rhythm. It rides on the
 * evidence record's metadata so the render prompt can lean on it without a
 * second store.
 */
export const ANCHOR_FOCUSES = [
  {
    id: "whole",
    label: "Whole photo",
    hint: "Keep everything in frame as the reference.",
    prompt: "Treat the whole reference photo as the truth: overall geometry, proportion and light.",
  },
  {
    id: "roof",
    label: "Roof",
    hint: "Pitch, ridge line, eaves and gutter.",
    prompt:
      "Anchor on the roof in the marked region: keep its pitch, ridge line, eaves overhang and gutter line exactly as photographed.",
  },
  {
    id: "facade",
    label: "Facade",
    hint: "Wall planes, cladding rhythm, entry.",
    prompt:
      "Anchor on the facade in the marked region: keep its wall planes, cladding coursing direction, entry position and street presence.",
  },
  {
    id: "windows",
    label: "Windows & doors",
    hint: "Opening sizes, spacing and sills.",
    prompt:
      "Anchor on the openings in the marked region: keep window and door sizes, head heights, sill lines and spacing unchanged.",
  },
  {
    id: "interior",
    label: "Interior space",
    hint: "Ceiling lines, daylight direction.",
    prompt:
      "Anchor on the interior in the marked region: keep the ceiling lines, room proportion, and the direction daylight enters from.",
  },
] as const;

export type AnchorFocusId = (typeof ANCHOR_FOCUSES)[number]["id"];

/** Normalised 0–1 box over the photo. */
export type AnchorRegion = { x: number; y: number; w: number; h: number };

export type PhotoAnchor = { focus: AnchorFocusId; region: AnchorRegion | null };

export function focusOf(id: string | null | undefined) {
  return ANCHOR_FOCUSES.find((entry) => entry.id === id) ?? ANCHOR_FOCUSES[0];
}

export function readAnchor(metadata: unknown): PhotoAnchor | null {
  if (!metadata || typeof metadata !== "object") return null;
  const raw = (metadata as { anchor?: unknown }).anchor;
  if (!raw || typeof raw !== "object") return null;
  const candidate = raw as { focus?: unknown; region?: unknown };
  const focus = focusOf(typeof candidate.focus === "string" ? candidate.focus : null).id;
  const region = candidate.region as AnchorRegion | null | undefined;
  const valid =
    region &&
    typeof region === "object" &&
    ["x", "y", "w", "h"].every((key) => typeof (region as Record<string, unknown>)[key] === "number");
  return { focus, region: valid ? (region as AnchorRegion) : null };
}

function pct(value: number) {
  return `${Math.round(value * 100)}%`;
}

/** Turn the owner's selection into prompt language the render can obey. */
export function anchorPromptLines(anchor: PhotoAnchor | null): string[] {
  if (!anchor) return [];
  const focus = focusOf(anchor.focus);
  const lines: string[] = [focus.prompt];
  if (anchor.region) {
    lines.push(
      `The marked region sits from ${pct(anchor.region.x)} to ${pct(
        anchor.region.x + anchor.region.w,
      )} across and ${pct(anchor.region.y)} to ${pct(
        anchor.region.y + anchor.region.h,
      )} down the reference photo. Outside that region, the model's own geometry and material choices lead.`,
    );
  }
  return lines;
}

/**
 * The one reader for everything Home Flow keeps on an evidence record's
 * metadata. Anchor, privacy, render bookkeeping and the frame a render grew
 * from all live in one JSON shape, so they are read in one place.
 */
export type EvidenceMeta = {
  anchor: PhotoAnchor | null;
  privacy: { masked: boolean; masks: number; modes: string[] } | null;
  heroView: string | null;
  heroSelected: boolean;
  anchorSource: string | null;
  anchorEvidenceId: string | null;
  anchorFocus: string | null;
  anchorCapturedAt: string | null;
  renderFeedback: string | null;
  pathwayTier: string | null;
  twinElementId: string | null;
};

const str = (value: unknown) => (typeof value === "string" && value.length > 0 ? value : null);

export function readEvidenceMeta(metadata: unknown): EvidenceMeta {
  const raw = (metadata && typeof metadata === "object" ? metadata : {}) as Record<string, unknown>;
  const privacyRaw = raw["privacy"] as Record<string, unknown> | undefined;
  return {
    anchor: readAnchor(metadata),
    privacy:
      privacyRaw && typeof privacyRaw === "object"
        ? {
            masked: privacyRaw["masked"] === true,
            masks: typeof privacyRaw["masks"] === "number" ? (privacyRaw["masks"] as number) : 0,
            modes: Array.isArray(privacyRaw["modes"]) ? (privacyRaw["modes"] as string[]) : [],
          }
        : null,
    heroView: str(raw["hero_view"]),
    heroSelected: raw["hero_selected"] === true,
    anchorSource: str(raw["anchor_source"]),
    anchorEvidenceId: str(raw["anchor_evidence_id"]),
    anchorFocus: str(raw["anchor_focus"]),
    anchorCapturedAt: str(raw["anchor_captured_at"]),
    renderFeedback: str(raw["render_feedback"]),
    pathwayTier: str(raw["pathway_tier"]),
    twinElementId: str(raw["twin_element_id"]),
  };
}