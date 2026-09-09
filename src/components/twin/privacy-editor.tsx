import { useRef, useState } from "react";

import { MASK_MODES, type MaskMode, type PrivacyMask } from "@/lib/privacy-mask";

type Props = {
  dataUrl: string;
  busy?: boolean;
  onCancel: () => void;
  onConfirm: (masks: PrivacyMask[]) => void;
};

const clamp = (value: number) => Math.min(1, Math.max(0, value));

/**
 * Drag over anything identifiable — faces, plates, house numbers, neighbours —
 * and choose blur or redact. The masks are burned into the photo in this
 * browser, so the untouched frame is never uploaded, anchored or rendered.
 */
export function PrivacyEditor({ dataUrl, busy, onCancel, onConfirm }: Props) {
  const frame = useRef<HTMLDivElement | null>(null);
  const [mode, setMode] = useState<MaskMode>("blur");
  const [masks, setMasks] = useState<PrivacyMask[]>([]);
  const [origin, setOrigin] = useState<{ x: number; y: number } | null>(null);
  const [draft, setDraft] = useState<PrivacyMask | null>(null);

  const pointAt = (event: React.PointerEvent) => {
    const rect = frame.current?.getBoundingClientRect();
    if (!rect) return { x: 0, y: 0 };
    return {
      x: clamp((event.clientX - rect.left) / rect.width),
      y: clamp((event.clientY - rect.top) / rect.height),
    };
  };

  const boxFrom = (a: { x: number; y: number }, b: { x: number; y: number }): PrivacyMask => ({
    x: Math.min(a.x, b.x),
    y: Math.min(a.y, b.y),
    w: Math.abs(a.x - b.x),
    h: Math.abs(a.y - b.y),
    mode,
  });

  return (
    <div className="rounded-md border border-border bg-card p-3">
      <p className="text-xs font-medium">Privacy check before upload</p>
      <p className="mt-1 text-[11px] text-muted-foreground">
        Drag over faces, plates, house numbers or anything you’d rather not share. Masks are burned
        into the photo here — the original never leaves this device.
      </p>

      <div className="mt-3 flex flex-wrap gap-2">
        {MASK_MODES.map((option) => (
          <button
            key={option.id}
            type="button"
            title={option.hint}
            onClick={() => setMode(option.id)}
            className={`rounded-md border px-2 py-1 text-[11px] ${
              mode === option.id ? "border-primary bg-primary/10 text-foreground" : "border-border text-muted-foreground"
            }`}
          >
            {option.label}
          </button>
        ))}
      </div>

      <div
        ref={frame}
        className="relative mt-3 touch-none select-none overflow-hidden rounded-md border border-border"
        onPointerDown={(event) => {
          if (busy) return;
          event.currentTarget.setPointerCapture(event.pointerId);
          const point = pointAt(event);
          setOrigin(point);
          setDraft(boxFrom(point, point));
        }}
        onPointerMove={(event) => {
          if (!origin) return;
          setDraft(boxFrom(origin, pointAt(event)));
        }}
        onPointerUp={() => {
          if (draft && draft.w > 0.02 && draft.h > 0.02) setMasks((current) => [...current, draft]);
          setOrigin(null);
          setDraft(null);
        }}
      >
        <img src={dataUrl} alt="Photo awaiting a privacy check" className="block w-full" draggable={false} />
        {[...masks, ...(draft ? [draft] : [])].map((mask, index) => (
          <div
            key={index}
            className="absolute border-2 border-primary/80"
            style={{
              left: `${mask.x * 100}%`,
              top: `${mask.y * 100}%`,
              width: `${mask.w * 100}%`,
              height: `${mask.h * 100}%`,
              backgroundColor: mask.mode === "redact" ? "rgba(17,17,17,0.92)" : "rgba(17,17,17,0.35)",
              backdropFilter: mask.mode === "blur" ? "blur(8px)" : undefined,
            }}
          />
        ))}
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-2">
        <button
          type="button"
          disabled={busy}
          onClick={() => onConfirm(masks)}
          className="rounded-md bg-primary px-3 py-2 text-xs font-medium text-primary-foreground hover:bg-primary/90 disabled:opacity-60"
        >
          {busy ? "Uploading…" : masks.length ? `Upload with ${masks.length} area${masks.length === 1 ? "" : "s"} hidden` : "Upload as-is"}
        </button>
        {masks.length > 0 && (
          <button
            type="button"
            disabled={busy}
            onClick={() => setMasks((current) => current.slice(0, -1))}
            className="rounded-md border border-border px-3 py-2 text-xs hover:border-primary/60"
          >
            Undo mask
          </button>
        )}
        <button
          type="button"
          disabled={busy}
          onClick={onCancel}
          className="rounded-md border border-border px-3 py-2 text-xs text-muted-foreground hover:border-primary/60"
        >
          Discard photo
        </button>
      </div>
    </div>
  );
}
