/**
 * Twin model — Phase 1 (2.5D isometric).
 *
 * The twin is a set of identified elements with relationships, not a
 * drawing. Geometry lives in grid units (1 unit = 0.5 m) so the homeowner
 * never types a coordinate. The isometric view here is a *projection* of
 * the elements; the elements plus their event history are the truth.
 *
 * Client-safe.
 */

export const UNIT_METRES = 0.5;

export type TwinElementKind =
  | "site"
  | "building"
  | "level"
  | "room"
  | "wall"
  | "opening"
  | "roof_plane"
  | "outdoor_zone"
  | "fixture"
  | "service";

export type BlockGeometry = {
  x: number;
  y: number;
  w: number;
  h: number;
  height?: number;
};

export type OpeningGeometry = {
  edge: "n" | "e" | "s" | "w";
  offset: number;
  width: number;
};

export type TwinElement = {
  id: string;
  property_id: string;
  parent_element_id: string | null;
  kind: TwinElementKind;
  label: string | null;
  geometry: Record<string, unknown>;
  relationships: Record<string, unknown>;
  attributes: Record<string, unknown>;
  confidence: number;
  source: string;
};

export type SurfaceKey = "floor" | "walls" | "ceiling" | "cladding" | "roof" | "ground";

export const SURFACES_BY_KIND: Record<string, SurfaceKey[]> = {
  room: ["floor", "walls", "ceiling", "cladding"],
  roof_plane: ["roof"],
  outdoor_zone: ["ground"],
  opening: [],
};

export const SURFACE_LABEL: Record<SurfaceKey, string> = {
  floor: "Floor",
  walls: "Walls",
  ceiling: "Ceiling",
  cladding: "Exterior cladding",
  roof: "Roof",
  ground: "Ground surface",
};

export function isBlock(el: TwinElement): boolean {
  const g = el.geometry as Partial<BlockGeometry>;
  return typeof g.x === "number" && typeof g.y === "number" && typeof g.w === "number" && typeof g.h === "number";
}

export function blockOf(el: TwinElement): BlockGeometry {
  const g = el.geometry as Partial<BlockGeometry>;
  return {
    x: g.x ?? 0,
    y: g.y ?? 0,
    w: g.w ?? 4,
    h: g.h ?? 4,
    height: g.height ?? (el.kind === "outdoor_zone" ? 0 : 5),
  };
}

export function areaSqm(el: TwinElement): number {
  const b = blockOf(el);
  return +(b.w * UNIT_METRES * (b.h * UNIT_METRES)).toFixed(1);
}

/** Isometric projection: grid space -> screen space. */
export const ISO = { tileX: 26, tileY: 15, tileZ: 9 };

export function project(x: number, y: number, z = 0) {
  return {
    sx: (x - y) * ISO.tileX,
    sy: (x + y) * ISO.tileY - z * ISO.tileZ,
  };
}

/** The starting home. A believable shape the homeowner corrects, not a blank page. */
export type SeedElement = {
  kind: TwinElementKind;
  label: string;
  geometry: BlockGeometry | OpeningGeometry;
  parentLabel?: string;
};

export const SEED_TWIN: SeedElement[] = [
  { kind: "outdoor_zone", label: "Front yard", geometry: { x: -2, y: 12, w: 18, h: 6, height: 0 } },
  { kind: "outdoor_zone", label: "Back yard", geometry: { x: -2, y: -6, w: 18, h: 6, height: 0 } },
  { kind: "room", label: "Living", geometry: { x: 0, y: 0, w: 8, h: 7, height: 5 } },
  { kind: "room", label: "Kitchen", geometry: { x: 8, y: 0, w: 6, h: 7, height: 5 } },
  { kind: "room", label: "Dining", geometry: { x: 8, y: 7, w: 6, h: 5, height: 5 } },
  { kind: "room", label: "Hall", geometry: { x: 0, y: 7, w: 3, h: 5, height: 5 } },
  { kind: "room", label: "Bedroom 1", geometry: { x: 3, y: 7, w: 5, h: 5, height: 5 } },
  { kind: "roof_plane", label: "Main roof", geometry: { x: 0, y: 0, w: 14, h: 12, height: 7 } },
];

/** Themes apply a coordinated material set in one move. */
export type ThemePreset = {
  id: string;
  name: string;
  blurb: string;
  /** material category per surface — resolved against the live library */
  surfaces: Partial<Record<SurfaceKey, string>>;
};

export const THEME_PRESETS: ThemePreset[] = [
  {
    id: "coastal-calm",
    name: "Coastal Calm",
    blurb: "Pale timber, chalk walls, soft light. Reads bigger and cooler.",
    surfaces: { floor: "flooring", walls: "paint", cladding: "cladding", roof: "roofing" },
  },
  {
    id: "warm-heritage",
    name: "Warm Heritage",
    blurb: "Deeper timber, clay tones, brick. Grounded and settled.",
    surfaces: { floor: "flooring", walls: "paint", cladding: "brick", roof: "roofing" },
  },
  {
    id: "quiet-modern",
    name: "Quiet Modern",
    blurb: "Stone, matte black trim, honest concrete. Calm and precise.",
    surfaces: { floor: "stone", walls: "paint", cladding: "cladding", roof: "roofing" },
  },
];