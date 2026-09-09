/**
 * Materials carry a human colour name, not a hex. The twin needs a hex to
 * draw with, so we translate — the material identity stays the truth.
 * Client-safe.
 */
const TINTS: Array<[RegExp, string]> = [
  [/chalk|bone|off white|soft white|white/i, "#efece5"],
  [/pale honey|pale|honey|oak|timber/i, "#d9b98a"],
  [/smoked|walnut|dark timber/i, "#8a6a4f"],
  [/clay|terracotta|warm clay/i, "#c08a67"],
  [/sand/i, "#d8bb92"],
  [/charcoal|black/i, "#3c3b38"],
  [/zinc|grey|gray/i, "#9aa0a0"],
  [/limestone|stone/i, "#ded8cb"],
  [/green|sage/i, "#a8b598"],
  [/blue/i, "#93a8b5"],
];

export function tintFromColour(colour: string | null | undefined): string | null {
  if (!colour) return null;
  for (const [pattern, hex] of TINTS) if (pattern.test(colour)) return hex;
  return "#cfc6b8";
}

export function shade(hex: string, amount = -0.18): string {
  const clean = hex.replace("#", "");
  const num = Number.parseInt(clean, 16);
  const channels = [(num >> 16) & 255, (num >> 8) & 255, num & 255].map((c) =>
    Math.max(0, Math.min(255, Math.round(c + c * amount))),
  );
  return `#${channels.map((c) => c.toString(16).padStart(2, "0")).join("")}`;
}