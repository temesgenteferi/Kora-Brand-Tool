/// <reference lib="webworker" />
// Renders off the main thread so sliders stay smooth during large renders, motion and exports.
import { Renderer, toSVG } from "./core";
import type { Request, Response } from "./protocol";
import { dims } from "../types";

const make = (w: number, h: number) => new OffscreenCanvas(w, h);
const r = new Renderer(make);
const post = (m: Response, t: Transferable[] = []) => (self as unknown as DedicatedWorkerGlobalScope).postMessage(m, t);

self.onmessage = async (e: MessageEvent<Request>) => {
  const m = e.data;
  try {
    if (m.type === "image") { r.setUpload(m.bitmap, m.key); post({ type: "ok", id: m.id }); return; }
    const s = m.settings;
    if (m.type === "preview") {
      const t0 = performance.now(), layer = r.build(s);
      let c: OffscreenCanvas;
      if (m.t !== undefined && s.motion.on) {
        const { W, H } = dims(s);
        c = make(Math.round(W * m.k), Math.round(H * m.k));
        r.drawFrame(c, s, m.t, m.k);
      } else {
        c = r.render(s, m.k) as OffscreenCanvas;
      }
      const bitmap = c.transferToImageBitmap();
      post({ type: "preview", id: m.id, bitmap, vector: layer.vector, empty: layer.empty, why: layer.why, ms: performance.now() - t0 }, [bitmap]);
    } else if (m.type === "png") {
      post({ type: "file", id: m.id, blob: await (r.render(s, s.scale) as OffscreenCanvas).convertToBlob({ type: "image/png" }) });
    } else if (m.type === "svg") {
      const layer = r.build(s);
      if (!layer.vector) throw new Error(layer.why || "This style has no SVG");
      post({ type: "file", id: m.id, blob: new Blob([toSVG(layer, s)], { type: "image/svg+xml" }) });
    } else if (m.type === "video") {
      const { encodeVideo } = await import("./export"); // the video library loads on first export
      const out = await encodeVideo(r, make, s, m.format, (done) => post({ type: "progress", id: m.id, done }));
      post({ type: "file", id: m.id, ...out });
    } else if (m.type === "frames") {
      const { encodeFrames } = await import("./export");
      const out = await encodeFrames(r, make, s, (done) => post({ type: "progress", id: m.id, done }));
      post({ type: "file", id: m.id, ...out });
    }
  } catch (err) {
    post({ type: "error", id: m.id, message: err instanceof Error ? err.message : String(err) });
  }
};
