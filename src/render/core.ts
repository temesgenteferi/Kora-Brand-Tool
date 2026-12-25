// Pure rendering: the same code runs in the worker (OffscreenCanvas) and, as a fallback, on the page.
import { brand, dims, pairOf, DESIGN_WIDTH, type Settings } from "../types";
import { planAt, type FramePlan } from "./motion";

export type AnyCanvas = OffscreenCanvas | HTMLCanvasElement;
export type Ctx = OffscreenCanvasRenderingContext2D | CanvasRenderingContext2D;
export type Img = ImageBitmap | AnyCanvas;

/** A finished picture as data, so the canvas and the SVG export draw the same thing. */
export interface Layer {
  empty: boolean;
  rects: [x: number, y: number, w: number, h: number, fill: string][];
  raster: { c: AnyCanvas; w: number; h: number } | null;
  vector: boolean;
  why: string;
}

const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
const clamp01 = (v: number) => clamp(v, 0, 1);
const hex = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const mixHex = (a: string, b: string, t: number) => {
  const A = hex(a), B = hex(b);
  return "#" + A.map((v, i) => Math.round(v + (B[i] - v) * t).toString(16).padStart(2, "0")).join("");
};
const rng = (seed: number) => { let s = seed >>> 0; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); };

export class Renderer {
  private upload: ImageBitmap | null = null;
  private uploadKey = "";
  private symbolCanvas: AnyCanvas | null = null;
  private lumCache = new Map<string, Float32Array<ArrayBuffer>>();
  private layerCache = new Map<string, Layer>();
  private symbolPath: Path2D;

  constructor(private make: (w: number, h: number) => AnyCanvas) {
    this.symbolPath = new Path2D(brand.symbol.path);
  }

  setUpload(img: ImageBitmap | null, key: string) {
    this.upload?.close();
    this.upload = img;
    this.uploadKey = key;
  }

  private ctx(c: AnyCanvas, opts?: CanvasRenderingContext2DSettings): Ctx {
    return c.getContext("2d", opts) as Ctx;
  }

  private source(s: Settings): Img | null {
    if (s.source === "upload") return this.upload;
    if (!this.symbolCanvas) {
      const N = 1400, c = this.make(N, N), x = this.ctx(c), k = N / brand.symbol.viewBox;
      x.fillStyle = "#fff"; x.fillRect(0, 0, N, N);
      x.scale(k, k); x.fillStyle = "#000"; x.fill(this.symbolPath);
      this.symbolCanvas = c;
    }
    return this.symbolCanvas;
  }

  /** Luminance of the cropped, softened and adjusted source at w×h, 0 dark to 1 light. */
  private lum(s: Settings, w: number, h: number): Float32Array<ArrayBuffer> | null {
    const im = this.source(s);
    if (!im) return null;
    const sw = im.width, sh = im.height, ar = w / h, z = s.src.zoom;
    let cw: number, ch: number;
    if (sw / sh > ar) { ch = sh / z; cw = ch * ar; } else { cw = sw / z; ch = cw / ar; }
    let x = s.src.fx * sw - cw / 2, y = s.src.fy * sh - ch / 2;
    if (s.source === "upload") {
      x = clamp(x, Math.min(0, sw - cw), Math.max(0, sw - cw));
      y = clamp(y, Math.min(0, sh - ch), Math.max(0, sh - ch));
    }
    const key = [s.source, this.uploadKey, sw, sh, x, y, cw, ch, w, h].join();
    let base = this.lumCache.get(key);
    if (!base) {
      // halve step by step for clean averaging, then draw at the working size
      let cur: Img = im, cx = x, cy = y, cW = cw, cH = ch;
      while (cW > w * 2.2 && cH > h * 2.2) {
        const tw = Math.max(1, Math.round(cW / 2)), th = Math.max(1, Math.round(cH / 2)), t = this.make(tw, th), tx = this.ctx(t);
        tx.fillStyle = "#fff"; tx.fillRect(0, 0, tw, th); tx.imageSmoothingQuality = "high";
        tx.drawImage(cur, cx, cy, cW, cH, 0, 0, tw, th);
        cur = t; cx = 0; cy = 0; cW = tw; cH = th;
      }
      const c = this.make(w, h), cx2 = this.ctx(c, { willReadFrequently: true });
      cx2.fillStyle = "#fff"; cx2.fillRect(0, 0, w, h); cx2.imageSmoothingQuality = "high";
      cx2.drawImage(cur, cx, cy, cW, cH, 0, 0, w, h);
      const d = cx2.getImageData(0, 0, w, h).data, L = new Float32Array(w * h);
      for (let i = 0; i < w * h; i++) L[i] = (0.2126 * d[i * 4] + 0.7152 * d[i * 4 + 1] + 0.0722 * d[i * 4 + 2]) / 255;
      base = L;
      this.lumCache.set(key, L);
      if (this.lumCache.size > 12) this.lumCache.delete(this.lumCache.keys().next().value!);
    }
    let L = Float32Array.from(base);
    const r = Math.round((s.src.blur * w) / DESIGN_WIDTH);
    if (r > 0) L = boxBlur(L, w, h, r);
    const { contrast: k, bright: b, invert } = s.src;
    for (let i = 0; i < L.length; i++) { let v = (L[i] - 0.5) * k + 0.5 + b; if (invert) v = 1 - v; L[i] = clamp01(v); }
    return L;
  }

  private rasterOf(s: Settings, w: number, h: number, light: (i: number) => boolean): AnyCanvas {
    const c = this.make(w, h), x = this.ctx(c), im = x.createImageData(w, h), P = pairOf(s), I = hex(P.ink), G = hex(P.ground);
    for (let i = 0; i < w * h; i++) {
      const col = light(i) ? G : I;
      im.data[i * 4] = col[0]; im.data[i * 4 + 1] = col[1]; im.data[i * 4 + 2] = col[2]; im.data[i * 4 + 3] = 255;
    }
    x.putImageData(im, 0, 0);
    return c;
  }

  /** The picture for a frame plan, cached so a motion's repeated states draw instantly. */
  build(s: Settings, plan: FramePlan = { seed: 7, jitter: 0, tile: 1 }): Layer {
    const { tile: _t, ...look } = plan;
    const { motion: _m, tile: _tl, scale: _sc, ...rest } = s;
    const key = JSON.stringify([rest, look, this.uploadKey]);
    const hit = this.layerCache.get(key);
    if (hit) { this.layerCache.delete(key); this.layerCache.set(key, hit); return hit; }
    const layer = this.buildFresh(s, plan);
    this.layerCache.set(key, layer);
    if (this.layerCache.size > 8) this.layerCache.delete(this.layerCache.keys().next().value!);
    return layer;
  }

  private buildFresh(s: Settings, plan: FramePlan): Layer {
    const { W, H } = dims(s), P = pairOf(s);
    const layer: Layer = { empty: false, rects: [], raster: null, vector: true, why: "" };
    if (!this.source(s)) return { ...layer, empty: true, vector: false };

    if (s.style === "pixel") {
      const g = s.pixel.grain, w = Math.ceil(W / g), h = Math.ceil(H / g), L = this.lum(s, w, h)!;
      const b = Math.max(1, Math.round((plan.block ?? s.pixel.block) / g)), lv = s.pixel.levels;
      const S = sat(L, w, h), bw = Math.ceil(w / b), bh = Math.ceil(h / b), Q = new Float32Array(bw * bh);
      for (let by = 0; by < bh; by++) for (let bx = 0; bx < bw; bx++) {
        const m = satMean(S, w, bx * b, by * b, Math.min(w, bx * b + b), Math.min(h, by * b + b));
        Q[by * bw + bx] = Math.round(m * (lv - 1)) / (lv - 1);
      }
      if (s.pixel.tone === "tint") {
        // merge runs of equal tone along each row, to keep the SVG small
        const B = b * g;
        for (let by = 0; by < bh; by++) {
          let x0 = 0;
          for (let bx = 1; bx <= bw; bx++) {
            if (bx === bw || Q[by * bw + bx] !== Q[by * bw + x0]) {
              layer.rects.push([x0 * B, by * B, (bx - x0) * B, B, mixHex(P.ink, P.ground, Q[by * bw + x0])]);
              x0 = bx;
            }
          }
        }
        return layer;
      }
      const r = rng(plan.seed);
      layer.raster = { c: this.rasterOf(s, w, h, (i) => r() < 0.06 + 0.9 * Q[Math.floor(Math.floor(i / w) / b) * bw + Math.floor((i % w) / b)]), w: w * g, h: h * g };
      layer.vector = false;
      layer.why = "Grain is single dots: use PNG, or choose Flat for SVG.";
      return layer;
    }

    // dither
    const d = plan.dot ?? s.dither.dot, w = Math.ceil(W / d), h = Math.ceil(H / d), L = this.lum(s, w, h)!;
    if (plan.jitter > 0) { const r = rng(plan.seed * 7919); for (let i = 0; i < L.length; i++) L[i] = clamp01(L[i] + (r() - 0.5) * 2 * plan.jitter); }
    const out = dither(L, w, h, s.dither.algo, plan.seed);
    layer.raster = { c: this.rasterOf(s, w, h, (i) => out[i] === 1), w: w * d, h: h * d };
    layer.vector = false;
    layer.why = "Dither is single dots: use PNG (3× stays sharp).";
    return layer;
  }

  /** Draws a layer at scale k into a canvas sized W·k × H·k. */
  draw(ctx: Ctx, layer: Layer, s: Settings, k: number, tileIn = 1) {
    const { W, H } = dims(s), P = pairOf(s);
    ctx.setTransform(k, 0, 0, k, 0, 0);
    ctx.fillStyle = P.ground; ctx.fillRect(0, 0, W, H);
    if (layer.empty) {
      ctx.fillStyle = P.ink; ctx.font = `500 ${Math.round(W / 40)}px Geist, system-ui, sans-serif`;
      ctx.textAlign = "center"; ctx.textBaseline = "middle";
      ctx.fillText("Drop an image here to start", W / 2, H / 2);
      return;
    }
    if (layer.raster) { ctx.imageSmoothingEnabled = false; ctx.drawImage(layer.raster.c, 0, 0, layer.raster.w, layer.raster.h); }
    for (const [x, y, w, h, f] of layer.rects) { ctx.fillStyle = f; ctx.fillRect(x, y, w + 0.4 / k, h + 0.4 / k); }
    if (s.tile.on && tileIn > 0) {
      const t = tileGeo(s), [fill, mark] = tileColors(s);
      // the tile arrives at the end of a reveal: fades in while settling from 92% to full size
      ctx.save(); ctx.globalAlpha = tileIn;
      const z = 0.92 + 0.08 * tileIn;
      ctx.translate(t.x, t.y); ctx.scale(z, z); ctx.translate(-t.x, -t.y);
      if (fill) {
        ctx.fillStyle = fill; ctx.beginPath(); ctx.roundRect(t.x - t.s / 2, t.y - t.s / 2, t.s, t.s, t.r); ctx.fill();
        if (s.tile.outline) { ctx.strokeStyle = fill === P.ink ? P.ground : P.ink; ctx.lineWidth = 2; ctx.stroke(); }
      }
      ctx.save(); ctx.translate(t.x - t.m / 2, t.y - t.m / 2); ctx.scale(t.m / brand.symbol.viewBox, t.m / brand.symbol.viewBox);
      ctx.fillStyle = mark; ctx.fill(this.symbolPath); ctx.restore();
      ctx.restore();
    }
  }

  render(s: Settings, k: number): AnyCanvas {
    const { W, H } = dims(s), c = this.make(Math.round(W * k), Math.round(H * k));
    this.draw(this.ctx(c), this.build(s), s, k);
    return c;
  }

  /** Draws the motion frame at time t (seconds) into an existing canvas at scale k. */
  drawFrame(c: AnyCanvas, s: Settings, t: number, k: number) {
    const plan = planAt(s, t);
    this.draw(this.ctx(c), this.build(s, plan), s, k, plan.tile);
  }
}

export function tileGeo(s: Settings) {
  const { W, H } = dims(s), sz = (s.tile.size / 100) * Math.min(W, H);
  return { s: sz, x: s.tile.cx * W, y: s.tile.cy * H, r: sz * 0.22, m: sz * 0.58 };
}
export function tileColors(s: Settings): [string | null, string] {
  const P = pairOf(s), f = s.tile.fill;
  if (f === "primary") return [brand.colors.primary, brand.colors.paper];
  if (f === "ink") return [P.ink, P.ground];
  if (f === "ground") return [P.ground, P.ink];
  return [null, P.ink];
}

const n2 = (v: number) => Math.round(v * 100) / 100;
export function toSVG(layer: Layer, s: Settings): string {
  const { W, H } = dims(s), P = pairOf(s);
  const o = [`<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">`, `<rect width="${W}" height="${H}" fill="${P.ground}"/>`];
  const byFill: Record<string, string[]> = {};
  for (const [x, y, w, h, f] of layer.rects) (byFill[f] ??= []).push(`M${n2(x)} ${n2(y)}h${n2(w)}v${n2(h)}h${n2(-w)}z`);
  for (const f in byFill) o.push(`<path fill="${f}" d="${byFill[f].join("")}"/>`);
  if (s.tile.on) {
    const t = tileGeo(s), [fill, mark] = tileColors(s);
    if (fill) o.push(`<rect x="${n2(t.x - t.s / 2)}" y="${n2(t.y - t.s / 2)}" width="${n2(t.s)}" height="${n2(t.s)}" rx="${n2(t.r)}" fill="${fill}"${s.tile.outline ? ` stroke="${fill === P.ink ? P.ground : P.ink}" stroke-width="2"` : ""}/>`);
    o.push(`<path fill="${mark}" transform="translate(${n2(t.x - t.m / 2)} ${n2(t.y - t.m / 2)}) scale(${(t.m / brand.symbol.viewBox).toFixed(5)})" d="${brand.symbol.path}"/>`);
  }
  o.push("</svg>");
  return o.join("\n");
}

function dither(L: Float32Array<ArrayBuffer>, w: number, h: number, algo: Settings["dither"]["algo"], seed = 3): Uint8Array {
  const out = new Uint8Array(w * h);
  if (algo === "bayer") {
    const M = [0, 32, 8, 40, 2, 34, 10, 42, 48, 16, 56, 24, 50, 18, 58, 26, 12, 44, 4, 36, 14, 46, 6, 38, 60, 28, 52, 20, 62, 30, 54, 22, 3, 35, 11, 43, 1, 33, 9, 41, 51, 19, 59, 27, 49, 17, 57, 25, 15, 47, 7, 39, 13, 45, 5, 37, 63, 31, 55, 23, 61, 29, 53, 21];
    for (let i = 0; i < w * h; i++) { const x = i % w, y = (i / w) | 0; out[i] = L[i] > (M[(y & 7) * 8 + (x & 7)] + 0.5) / 64 ? 1 : 0; }
    return out;
  }
  if (algo === "noise") { const r = rng(seed === 7 ? 3 : seed); for (let i = 0; i < w * h; i++) out[i] = L[i] > r() ? 1 : 0; return out; }
  const kern = algo === "floyd"
    ? [[1, 0, 7 / 16], [-1, 1, 3 / 16], [0, 1, 5 / 16], [1, 1, 1 / 16]]
    : [[1, 0, 1 / 8], [2, 0, 1 / 8], [-1, 1, 1 / 8], [0, 1, 1 / 8], [1, 1, 1 / 8], [0, 2, 1 / 8]];
  const e = Float32Array.from(L);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x, o = e[i], n = o < 0.5 ? 0 : 1, err = o - n;
    out[i] = n;
    for (const [dx, dy, f] of kern) { const X = x + dx, Y = y + dy; if (X >= 0 && X < w && Y < h) e[Y * w + X] += err * f; }
  }
  return out;
}

function boxBlur(src: Float32Array<ArrayBuffer>, w: number, h: number, r: number): Float32Array<ArrayBuffer> {
  let a = src, b = new Float32Array(w * h);
  const n = 2 * r + 1;
  for (let pass = 0; pass < 3; pass++) {
    for (let y = 0; y < h; y++) {
      const row = y * w; let acc = 0;
      for (let x = -r; x <= r; x++) acc += a[row + clamp(x, 0, w - 1)];
      for (let x = 0; x < w; x++) { b[row + x] = acc / n; acc += a[row + Math.min(w - 1, x + r + 1)] - a[row + Math.max(0, x - r)]; }
    }
    [a, b] = [b, a];
    for (let x = 0; x < w; x++) {
      let acc = 0;
      for (let y = -r; y <= r; y++) acc += a[clamp(y, 0, h - 1) * w + x];
      for (let y = 0; y < h; y++) { b[y * w + x] = acc / n; acc += a[Math.min(h - 1, y + r + 1) * w + x] - a[Math.max(0, y - r) * w + x]; }
    }
    [a, b] = [b, a];
  }
  return a;
}
function sat(L: Float32Array<ArrayBuffer>, w: number, h: number): Float64Array {
  const s = new Float64Array((w + 1) * (h + 1));
  for (let y = 0; y < h; y++) { let row = 0; for (let x = 0; x < w; x++) { row += L[y * w + x]; s[(y + 1) * (w + 1) + x + 1] = s[y * (w + 1) + x + 1] + row; } }
  return s;
}
function satMean(s: Float64Array, w: number, x0: number, y0: number, x1: number, y1: number): number {
  const W1 = w + 1;
  return (s[y1 * W1 + x1] - s[y0 * W1 + x1] - s[y1 * W1 + x0] + s[y0 * W1 + x0]) / Math.max(1, (x1 - x0) * (y1 - y0));
}
