import brandJson from "./brand/kora.json";

export interface Pair { id: string; name: string; ink: string; ground: string }
export interface Format { id: string; name: string; ratio: number }
export interface Brand {
  name: string;
  title: string;
  tagline: string;
  storageKey: string;
  fileprefix: string;
  symbol: { viewBox: number; centre: [number, number]; path: string };
  colors: { primary: string; paper: string; ink: string };
  pairs: Pair[];
  formats: Format[];
}
export const brand = brandJson as unknown as Brand;

export type Source = "upload" | "symbol";
export type Style = "pixel" | "dither";
export type DitherAlgo = "atkinson" | "floyd" | "bayer" | "noise";
export type TileFill = "primary" | "ink" | "ground" | "none";
export type MotionType = "reveal" | "grain";

export interface Settings {
  v: 1;
  source: Source;
  style: Style;
  pair: string;
  format: string;
  scale: 1 | 2 | 3;
  src: { zoom: number; fx: number; fy: number; blur: number; contrast: number; bright: number; invert: boolean };
  pixel: { block: number; levels: number; tone: "grain" | "tint"; grain: number };
  dither: { dot: number; algo: DitherAlgo };
  tile: { on: boolean; size: number; fill: TileFill; outline: boolean; cx: number; cy: number };
  /** Off: a still. On: the still becomes the last frame of a motion. */
  motion: { on: boolean; type: MotionType; duration: number; hold: number; loop: boolean; fps: number };
}

/** Every size in the settings is in px at this design width; exports multiply it by the scale. */
export const DESIGN_WIDTH = 1440;

export const DEFAULTS: Settings = {
  v: 1,
  source: "symbol",
  style: "pixel",
  pair: brand.pairs[0].id,
  format: brand.formats[0].id,
  scale: 2,
  src: { zoom: 0.76, fx: brand.symbol.centre[0], fy: brand.symbol.centre[1], blur: 27, contrast: 1.1, bright: 0, invert: false },
  pixel: { block: 18, levels: 4, tone: "grain", grain: 1 },
  dither: { dot: 3, algo: "atkinson" },
  tile: { on: false, size: 33, fill: "primary", outline: false, cx: 0.5, cy: 0.5 },
  motion: { on: false, type: "reveal", duration: 4, hold: 1.5, loop: true, fps: 30 },
};

export function dims(s: Settings): { W: number; H: number } {
  const f = brand.formats.find((x) => x.id === s.format) ?? brand.formats[0];
  return { W: DESIGN_WIDTH, H: Math.round(DESIGN_WIDTH / f.ratio) };
}
export const pairOf = (s: Settings): Pair => brand.pairs.find((p) => p.id === s.pair) ?? brand.pairs[0];

/** Overlays plain objects onto a copy of `base`, keeping only keys `base` knows, with the same type. */
export function merge<T>(base: T, patch: unknown): T {
  const out = structuredClone(base) as Record<string, unknown>;
  if (!patch || typeof patch !== "object") return out as T;
  for (const [k, v] of Object.entries(patch as Record<string, unknown>)) {
    if (!(k in out)) continue;
    const cur = out[k];
    if (cur && typeof cur === "object") out[k] = merge(cur, v);
    else if (typeof v === typeof cur) out[k] = v;
  }
  return out as T;
}
