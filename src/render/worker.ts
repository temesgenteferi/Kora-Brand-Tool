/// <reference lib="webworker" />
// Renders off the main thread so sliders stay smooth during large renders and 3× exports.
import { Renderer, toSVG } from "./core";
import type { Settings } from "../types";
import type { Request, Response } from "./protocol";

const r = new Renderer((w, h) => new OffscreenCanvas(w, h));
const post = (m: Response, t: Transferable[] = []) => (self as unknown as DedicatedWorkerGlobalScope).postMessage(m, t);

self.onmessage = async (e: MessageEvent<Request>) => {
  const m = e.data;
  try {
    if (m.type === "image") { r.setUpload(m.bitmap, m.key); post({ type: "ok", id: m.id }); return; }
    const s: Settings = m.settings;
    if (m.type === "preview") {
      const t0 = performance.now(), layer = r.build(s);
      const c = r.render(s, m.k) as OffscreenCanvas, bitmap = c.transferToImageBitmap();
      post({ type: "preview", id: m.id, bitmap, vector: layer.vector, empty: layer.empty, why: layer.why, ms: performance.now() - t0 }, [bitmap]);
    } else if (m.type === "png") {
      const blob = await (r.render(s, s.scale) as OffscreenCanvas).convertToBlob({ type: "image/png" });
      post({ type: "file", id: m.id, blob });
    } else if (m.type === "svg") {
      const layer = r.build(s);
      if (!layer.vector) throw new Error(layer.why || "This style has no SVG");
      post({ type: "file", id: m.id, blob: new Blob([toSVG(layer, s)], { type: "image/svg+xml" }) });
    }
  } catch (err) {
    post({ type: "error", id: m.id, message: err instanceof Error ? err.message : String(err) });
  }
};
