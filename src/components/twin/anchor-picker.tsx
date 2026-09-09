import { useRef, useState } from "react";

import { ANCHOR_FOCUSES, focusOf, type AnchorFocusId, type AnchorRegion, type PhotoAnchor } from "@/lib/photo-anchor";

type Props = {
  url: string;
  anchor: PhotoAnchor | null;
  busy?: boolean;
  onSave: (anchor: { focus: AnchorFocusId; region: AnchorRegion | null }) => void;
};

const clamp = (value: number) => Math.min(1, Math.max(0, value));

/**
 * Drag a box over the photo, then say what that box is. The owner points at
 * what is true in their own photo; the render obeys it.
 */
export function AnchorPicker({ url, anchor, busy, onSave }: Props) {
  const frame = useRef<HTMLDivElement | null>(null);
  const [focus, setFocus] = useState<AnchorFocusId>(anchor?.focus ?? "whole");
  const [region, setRegion] = useState<AnchorRegion | null>(anchor?.region ?? null);
  const [origin, setOrigin] = useState<{ x: number; y: number } | null>(null);

  const pointAt = (event: React.PointerEvent) => {
    const rect = frame.current?.getBoundingClientRect();
    if (!rect) return { x: 0, y: 0 };
    return {
      x: clamp((event.clientX - rect.left) / rect.width),
      y: clamp((event.clientY - rect.top) / rect.height),
    };
  };

  const boxFrom = (a: { x: number; y: number }, b: { x: number; y: number }): AnchorRegion => ({
    x: Math.min(a.x, b.x),
    y: Math.min(a.y, b.y),
    w: Math.abs(a.x - b.x),
    h: Math.abs(a.y - b.y),
  });

  const dirty = focus !== (anchor?.focus ?? "whole") || JSON.stringify(region) !== JSON.stringify(anchor?.region ?? null);

  return (
    <div className="space-y-3">
      <div
        ref={frame}
        className="relative select-none overflow-hidden rounded-md border border-border touch-none"
        onPointerDown={(event) => {
          if (busy) return;
          event.currentTarget.setPointerCapture(event.pointerId);
          const point = pointAt(event);
          setOrigin(point);
          setRegion({ ...point, w: 0, h: 0 });
        }}
        onPointerMove={(event) => {
          if (!origin) return;
          setRegion(boxFrom(origin, pointAt(event)));
        }}
        onPointerUp={(event) => {
          if (!origin) return;
          const box = boxFrom(origin, pointAt(event));
          setOrigin(null);
          setRegion(box.w < 0.03 || box.h < 0.03 ? null : box);
        }}
      >
        <img src={url} alt="Your photo of this home — drag to mark the anchor region" className="block w-full" />
        {region && (
          <div
            className="pointer-events-none absolute border-2 border-primary bg-primary/10"
            style={{
              left: `${region.x * 100}%`,
              top: `${region.y * 100}%`,
              width: `${region.w * 100}%`,
              height: `${region.h * 100}%`,
            }}
          >
            <span className="absolute -top-6 left-0 rounded bg-primary px-1.5 py-0.5 text-[10px] font-medium text-primary-foreground">
              {focusOf(focus).label}
            </span>
          </div>
        )}
      </div>

      <p className="text-[11px] text-muted-foreground">
        Drag across the photo to mark the part that should hold true, then say what it is.
      </p>

      <div className="flex flex-wrap gap-1.5">
        {ANCHOR_FOCUSES.map((entry) => (
          <button
            key={entry.id}
            type="button"
            title={entry.hint}
            onClick={() => setFocus(entry.id)}
            className={`rounded-full border px-2.5 py-1 text-[11px] transition-colors ${
              focus === entry.id
                ? "border-primary bg-primary text-primary-foreground"
                : "border-border text-muted-foreground hover:border-primary/60"
            }`}
          >
            {entry.label}
          </button>
        ))}
      </div>

      <div className="flex items-center gap-3">
        <button
          type="button"
          disabled={busy || !dirty}
          onClick={() => onSave({ focus, region })}
          className="rounded-md bg-primary px-3 py-2 text-xs font-medium text-primary-foreground hover:bg-primary/90 disabled:opacity-50"
        >
          {busy ? "Saving…" : "Use this as the anchor"}
        </button>
        {region && (
          <button
            type="button"
            onClick={() => setRegion(null)}
            className="text-[11px] text-muted-foreground underline hover:text-foreground"
          >
            Clear region
          </button>
        )}
      </div>
      <p className="text-[11px] text-muted-foreground">{focusOf(focus).hint}</p>
    </div>
  );
}