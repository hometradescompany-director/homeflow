/**
 * Privacy masks are applied in the browser, before the photo is uploaded.
 * The original frame never leaves the owner's device — what lands in evidence
 * is already redacted, so anchoring and rendering can only ever read the
 * version the owner consented to share.
 */
export type MaskMode = "blur" | "redact";

export type PrivacyMask = {
  /** Normalised 0..1 box over the image. */
  x: number;
  y: number;
  w: number;
  h: number;
  mode: MaskMode;
};

export type PrivacyRecord = {
  masked: boolean;
  masks: number;
  modes: MaskMode[];
};

export const MASK_MODES: { id: MaskMode; label: string; hint: string }[] = [
  { id: "blur", label: "Blur", hint: "Softens the area — shapes stay, detail goes" },
  { id: "redact", label: "Redact", hint: "Paints the area out completely" },
];

const MAX_EDGE = 1600;
const clamp01 = (value: number) => Math.min(1, Math.max(0, value));

export const normaliseMask = (mask: PrivacyMask): PrivacyMask => ({
  x: clamp01(mask.x),
  y: clamp01(mask.y),
  w: clamp01(mask.w),
  h: clamp01(mask.h),
  mode: mask.mode,
});

const loadImage = (src: string) =>
  new Promise<HTMLImageElement>((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error("Could not read that image"));
    image.src = src;
  });

/**
 * Flatten the masks into the pixels and hand back a fresh data URL. Nothing
 * reversible is kept: a blur is re-drawn from the blurred pixels, a redaction
 * is painted over.
 */
export async function applyPrivacyMasks(
  dataUrl: string,
  masks: PrivacyMask[],
): Promise<{ dataUrl: string; mediaType: string; privacy: PrivacyRecord }> {
  const image = await loadImage(dataUrl);
  const scale = Math.min(1, MAX_EDGE / Math.max(image.naturalWidth, image.naturalHeight));
  const width = Math.max(1, Math.round(image.naturalWidth * scale));
  const height = Math.max(1, Math.round(image.naturalHeight * scale));

  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("This browser could not process the photo");
  ctx.drawImage(image, 0, 0, width, height);

  for (const raw of masks) {
    const mask = normaliseMask(raw);
    const x = Math.round(mask.x * width);
    const y = Math.round(mask.y * height);
    const w = Math.max(1, Math.round(mask.w * width));
    const h = Math.max(1, Math.round(mask.h * height));
    if (mask.mode === "redact") {
      ctx.save();
      ctx.fillStyle = "#111111";
      ctx.fillRect(x, y, w, h);
      ctx.restore();
      continue;
    }
    // Blur: pull the region out, shrink it hard, and paint it back enlarged.
    const tile = document.createElement("canvas");
    const tw = Math.max(1, Math.round(w / 14));
    const th = Math.max(1, Math.round(h / 14));
    tile.width = tw;
    tile.height = th;
    const tileCtx = tile.getContext("2d");
    if (!tileCtx) continue;
    tileCtx.drawImage(canvas, x, y, w, h, 0, 0, tw, th);
    ctx.save();
    ctx.filter = `blur(${Math.max(2, Math.round(Math.min(w, h) / 12))}px)`;
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(tile, 0, 0, tw, th, x, y, w, h);
    ctx.restore();
  }

  return {
    dataUrl: canvas.toDataURL("image/jpeg", 0.9),
    mediaType: "image/jpeg",
    privacy: {
      masked: masks.length > 0,
      masks: masks.length,
      modes: Array.from(new Set(masks.map((mask) => mask.mode))),
    },
  };
}
