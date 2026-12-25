// What each moment of a motion looks like. The renderer turns a plan into pixels.
import { dims, type Settings } from "../types";

export interface FramePlan {
  /** Pixel block size, design px (pixel style). Absent: the still's own value. */
  block?: number;
  /** Dither dot size, design px (dither style). Absent: the still's own value. */
  dot?: number;
  /** Grain and random-dither seed. 7 is the still's seed, so a motion ends on the exact still. */
  seed: number;
  /** Light noise added before dithering, so ordered and diffused dots shimmer. */
  jitter: number;
  /** Symbol tile arrival, 0 hidden to 1 settled. */
  tile: number;
}

const clamp01 = (v: number) => Math.max(0, Math.min(1, v));
const easeInOut = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);
const easeOut = (t: number) => 1 - (1 - t) ** 3;

/** Live grain changes 12 times a second: on twos at 24 fps, a film-like rate rather than video noise. */
export const GRAIN_RATE = 12;

/** Motion renders at most 2× (2880 px wide): beyond that many video encoders refuse, and frame folders get huge. */
export const MOTION_MAX_SCALE = 2;

/** Seconds of video a motion makes. */
export function motionLength(s: Settings): number {
  return s.motion.type === "reveal" ? s.motion.duration + s.motion.hold : s.motion.duration;
}

/** Block or dot sizes a reveal steps through, coarse to the still's own size. */
export function revealSteps(s: Settings): number[] {
  const { W, H } = dims(s), short = Math.min(W, H);
  const target = s.style === "pixel" ? s.pixel.block : s.dither.dot;
  const start = s.style === "pixel" ? Math.max(target, Math.round(short / 5)) : Math.max(target, Math.round(short / 36));
  const out: number[] = [];
  for (let v = start; v > target * 1.25; v /= 1.6) out.push(Math.round(v));
  out.push(target);
  return [...new Set(out)];
}

export function planAt(s: Settings, t: number): FramePlan {
  const m = s.motion;
  if (!m.on) return { seed: 7, jitter: 0, tile: 1 };

  if (m.type === "grain") {
    const n = Math.max(1, Math.round(m.duration * GRAIN_RATE)), step = Math.floor(t * GRAIN_RATE) % n;
    return { seed: 7 + step, jitter: s.style === "dither" && s.dither.algo !== "noise" ? 0.05 : 0, tile: 1 };
  }

  // reveal: coarse blocks resolve to the still, then the tile arrives
  const D = m.duration, tileOn = s.tile.on, resolveEnd = tileOn ? D * 0.78 : D;
  const sizes = revealSteps(s), last = sizes.length - 1;
  const i = Math.min(last, Math.floor(easeInOut(clamp01(t / resolveEnd)) * sizes.length));
  const tile = tileOn ? easeOut(clamp01((t - D * 0.72) / (D * 0.28))) : 1;
  const seed = i === last ? 7 : 101 + i;
  return s.style === "pixel" ? { block: sizes[i], seed, jitter: 0, tile } : { dot: sizes[i], seed, jitter: 0, tile };
}
