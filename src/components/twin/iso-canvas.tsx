/**
 * Isometric projection of the twin. The canvas is a *view* of the elements;
 * every drag emits an intent the server turns into an event.
 */
import { useMemo, useRef, useState } from "react";

import {
  ISO,
  UNIT_METRES,
  blockOf,
  project,
  type BlockGeometry,
  type TwinElement,
} from "@/lib/twin-model";

export type SurfaceTint = Record<string, { top?: string; side?: string }>;

type Props = {
  elements: TwinElement[];
  tints: SurfaceTint;
  selectedId: string | null;
  onSelect: (id: string | null) => void;
  onCommit: (elementId: string, geometry: BlockGeometry, intent: "move" | "resize") => void;
  disabled?: boolean;
};

const KIND_BASE: Record<string, { top: string; side: string }> = {
  room: { top: "hsl(32 26% 82%)", side: "hsl(32 22% 68%)" },
  roof_plane: { top: "hsl(24 18% 46%)", side: "hsl(24 18% 34%)" },
  outdoor_zone: { top: "hsl(96 16% 76%)", side: "hsl(96 14% 64%)" },
};

function screenDeltaToGrid(dx: number, dy: number) {
  return {
    gx: (dx / ISO.tileX + dy / ISO.tileY) / 2,
    gy: (dy / ISO.tileY - dx / ISO.tileX) / 2,
  };
}

export function IsoCanvas({ elements, tints, selectedId, onSelect, onCommit, disabled }: Props) {
  const svgRef = useRef<SVGSVGElement | null>(null);
  const [draft, setDraft] = useState<{ id: string; geometry: BlockGeometry; intent: "move" | "resize" } | null>(null);
  const drag = useRef<{
    id: string;
    intent: "move" | "resize";
    startX: number;
    startY: number;
    origin: BlockGeometry;
  } | null>(null);

  const blocks = useMemo(
    () =>
      elements
        .filter((el) => el.kind === "room" || el.kind === "roof_plane" || el.kind === "outdoor_zone")
        .map((el) => ({ el, block: blockOf(el) }))
        .sort((a, b) => {
          const rank = (kind: string) => (kind === "outdoor_zone" ? 0 : kind === "room" ? 1 : 2);
          const layer = rank(a.el.kind) - rank(b.el.kind);
          if (layer !== 0) return layer;
          return a.block.x + a.block.y - (b.block.x + b.block.y);
        }),
    [elements],
  );

  const view = useMemo(() => {
    const xs: number[] = [];
    const ys: number[] = [];
    for (const { block } of blocks) {
      for (const [gx, gy] of [
        [block.x, block.y],
        [block.x + block.w, block.y],
        [block.x, block.y + block.h],
        [block.x + block.w, block.y + block.h],
      ] as const) {
        const p = project(gx, gy, 0);
        xs.push(p.sx);
        ys.push(p.sy);
        ys.push(p.sy - (block.height ?? 0) * ISO.tileZ);
      }
    }
    if (!xs.length) return { minX: -200, minY: -120, width: 400, height: 300 };
    const pad = 60;
    const minX = Math.min(...xs) - pad;
    const maxX = Math.max(...xs) + pad;
    const minY = Math.min(...ys) - pad;
    const maxY = Math.max(...ys) + pad;
    return { minX, minY, width: maxX - minX, height: maxY - minY };
  }, [blocks]);

  function geometryFor(el: TwinElement, block: BlockGeometry) {
    if (draft && draft.id === el.id) return draft.geometry;
    return block;
  }

  function onPointerDown(
    event: React.PointerEvent<SVGGElement>,
    el: TwinElement,
    block: BlockGeometry,
    intent: "move" | "resize",
  ) {
    if (disabled) return;
    event.stopPropagation();
    onSelect(el.id);
    (event.target as Element).setPointerCapture?.(event.pointerId);
    drag.current = { id: el.id, intent, startX: event.clientX, startY: event.clientY, origin: block };
  }

  function onPointerMove(event: React.PointerEvent<SVGSVGElement>) {
    const current = drag.current;
    if (!current || !svgRef.current) return;
    const scale = view.width / svgRef.current.getBoundingClientRect().width;
    const { gx, gy } = screenDeltaToGrid(
      (event.clientX - current.startX) * scale,
      (event.clientY - current.startY) * scale,
    );
    const origin = current.origin;
    const geometry: BlockGeometry =
      current.intent === "move"
        ? { ...origin, x: Math.round(origin.x + gx), y: Math.round(origin.y + gy) }
        : {
            ...origin,
            w: Math.max(2, Math.round(origin.w + gx)),
            h: Math.max(2, Math.round(origin.h + gy)),
          };
    setDraft({ id: current.id, geometry, intent: current.intent });
  }

  function onPointerUp() {
    const current = drag.current;
    drag.current = null;
    if (!current || !draft || draft.id !== current.id) {
      setDraft(null);
      return;
    }
    const changed =
      draft.geometry.x !== current.origin.x ||
      draft.geometry.y !== current.origin.y ||
      draft.geometry.w !== current.origin.w ||
      draft.geometry.h !== current.origin.h;
    if (changed) onCommit(current.id, draft.geometry, current.intent);
    setDraft(null);
  }

  return (
    <svg
      ref={svgRef}
      role="img"
      aria-label="Isometric view of your home"
      viewBox={`${view.minX} ${view.minY} ${view.width} ${view.height}`}
      className="w-full h-full touch-none select-none"
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerLeave={onPointerUp}
      onPointerDown={() => onSelect(null)}
    >
      <defs>
        <linearGradient id="twin-sky" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="hsl(35 30% 97%)" />
          <stop offset="100%" stopColor="hsl(30 20% 91%)" />
        </linearGradient>
      </defs>
      <rect x={view.minX} y={view.minY} width={view.width} height={view.height} fill="url(#twin-sky)" />

      {blocks.map(({ el, block: stored }) => {
        const block = geometryFor(el, stored);
        const base = KIND_BASE[el.kind] ?? KIND_BASE["room"]!;
        const tint = tints[el.id] ?? {};
        const top = tint.top ?? base.top;
        const side = tint.side ?? base.side;
        const z = block.height ?? 0;

        const c = {
          nw: project(block.x, block.y, z),
          ne: project(block.x + block.w, block.y, z),
          se: project(block.x + block.w, block.y + block.h, z),
          sw: project(block.x, block.y + block.h, z),
        };
        const g = {
          ne: project(block.x + block.w, block.y, 0),
          se: project(block.x + block.w, block.y + block.h, 0),
          sw: project(block.x, block.y + block.h, 0),
        };
        const selected = selectedId === el.id;
        const centre = project(block.x + block.w / 2, block.y + block.h / 2, z);

        return (
          <g
            key={el.id}
            className={disabled ? "" : "cursor-grab"}
            onPointerDown={(event) => onPointerDown(event, el, stored, "move")}
          >
            {z > 0 && (
              <>
                <polygon
                  points={`${c.sw.sx},${c.sw.sy} ${c.se.sx},${c.se.sy} ${g.se.sx},${g.se.sy} ${g.sw.sx},${g.sw.sy}`}
                  fill={side}
                  stroke="hsl(28 20% 40% / 0.35)"
                  strokeWidth={1}
                />
                <polygon
                  points={`${c.se.sx},${c.se.sy} ${c.ne.sx},${c.ne.sy} ${g.ne.sx},${g.ne.sy} ${g.se.sx},${g.se.sy}`}
                  fill={side}
                  fillOpacity={0.82}
                  stroke="hsl(28 20% 40% / 0.35)"
                  strokeWidth={1}
                />
              </>
            )}
            <polygon
              points={`${c.nw.sx},${c.nw.sy} ${c.ne.sx},${c.ne.sy} ${c.se.sx},${c.se.sy} ${c.sw.sx},${c.sw.sy}`}
              fill={top}
              stroke={selected ? "hsl(18 62% 44%)" : "hsl(28 20% 40% / 0.4)"}
              strokeWidth={selected ? 2.5 : 1}
            />
            {el.kind !== "outdoor_zone" && (
              <text
                x={centre.sx}
                y={centre.sy + 4}
                textAnchor="middle"
                className="pointer-events-none"
                fontSize={11}
                fill="hsl(24 18% 26%)"
              >
                {el.label}
              </text>
            )}
            {el.kind === "outdoor_zone" && (
              <text
                x={centre.sx}
                y={centre.sy + 4}
                textAnchor="middle"
                className="pointer-events-none"
                fontSize={10}
                fill="hsl(24 14% 38%)"
              >
                {el.label}
              </text>
            )}
            {selected && !disabled && (
              <g onPointerDown={(event) => onPointerDown(event, el, stored, "resize")} className="cursor-nwse-resize">
                <circle cx={c.se.sx} cy={c.se.sy} r={7} fill="hsl(18 62% 44%)" />
                <title>{`Resize ${el.label ?? "element"} — ${(block.w * UNIT_METRES).toFixed(1)}m x ${(
                  block.h * UNIT_METRES
                ).toFixed(1)}m`}</title>
              </g>
            )}
          </g>
        );
      })}
    </svg>
  );
}