// One interface for the page: a worker where the browser supports OffscreenCanvas, the page itself otherwise.
import { Renderer, toSVG } from "./core";
import type { VideoFormat } from "./export";
import { dims, type Settings } from "../types";
import type { FileResult, PreviewResult, Request, Response } from "./protocol";

type Progress = (done: number) => void;
export interface RenderClient {
  setImage(bitmap: ImageBitmap | null, key: string): Promise<void>;
  /** A still, or with `t` the motion frame at t seconds. */
  preview(s: Settings, k: number, t?: number): Promise<PreviewResult>;
  png(s: Settings): Promise<Blob>;
  svg(s: Settings): Promise<Blob>;
  video(s: Settings, format: VideoFormat, progress: Progress): Promise<FileResult>;
  frames(s: Settings, progress: Progress): Promise<FileResult>;
}

type DistributiveOmit<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never;

function workerClient(): RenderClient {
  const w = new Worker(new URL("./worker.ts", import.meta.url), { type: "module" });
  let next = 1;
  const waiting = new Map<number, { ok: (v: Response) => void; no: (e: Error) => void; progress?: Progress }>();
  w.onmessage = (e: MessageEvent<Response>) => {
    const d = e.data, p = waiting.get(d.id);
    if (!p) return;
    if (d.type === "progress") { p.progress?.(d.done); return; }
    waiting.delete(d.id);
    if (d.type === "error") p.no(new Error(d.message)); else p.ok(d);
  };
  const send = (req: DistributiveOmit<Request, "id">, transfer: Transferable[] = [], progress?: Progress) =>
    new Promise<Response>((ok, no) => {
      const id = next++;
      waiting.set(id, { ok, no, progress });
      w.postMessage({ ...req, id } as Request, transfer);
    });
  const file = async (req: DistributiveOmit<Request, "id">, progress?: Progress) => (await send(req, [], progress)) as Response & FileResult;
  return {
    async setImage(bitmap, key) { await send({ type: "image", bitmap, key }, bitmap ? [bitmap] : []); },
    async preview(settings, k, t) { return (await send({ type: "preview", settings, k, t })) as Response & PreviewResult; },
    async png(settings) { return (await file({ type: "png", settings })).blob; },
    async svg(settings) { return (await file({ type: "svg", settings })).blob; },
    video: (settings, format, progress) => file({ type: "video", settings, format }, progress),
    frames: (settings, progress) => file({ type: "frames", settings }, progress),
  };
}

function inlineClient(): RenderClient {
  const make = (w: number, h: number) => Object.assign(document.createElement("canvas"), { width: w, height: h });
  const r = new Renderer(make);
  return {
    async setImage(bitmap, key) { r.setUpload(bitmap, key); },
    async preview(s, k, t) {
      const t0 = performance.now(), layer = r.build(s);
      let c: HTMLCanvasElement;
      if (t !== undefined && s.motion.on) { const { W, H } = dims(s); c = make(Math.round(W * k), Math.round(H * k)); r.drawFrame(c, s, t, k); }
      else c = r.render(s, k) as HTMLCanvasElement;
      return { bitmap: await createImageBitmap(c), vector: layer.vector, empty: layer.empty, why: layer.why, ms: performance.now() - t0 };
    },
    async png(s) {
      const c = r.render(s, s.scale) as HTMLCanvasElement;
      const b = await new Promise<Blob | null>((ok) => c.toBlob(ok, "image/png"));
      if (!b) throw new Error("That size is too large for this browser: try 2×");
      return b;
    },
    async svg(s) {
      const layer = r.build(s);
      if (!layer.vector) throw new Error(layer.why);
      return new Blob([toSVG(layer, s)], { type: "image/svg+xml" });
    },
    // the video library loads only when a motion is exported
    video: async (s, format, progress) => (await import("./export")).encodeVideo(r, make, s, format, progress),
    frames: async (s, progress) => (await import("./export")).encodeFrames(r, make, s, progress),
  };
}

export function createClient(): RenderClient {
  const ok = typeof Worker !== "undefined" && typeof OffscreenCanvas !== "undefined" && "transferToImageBitmap" in OffscreenCanvas.prototype;
  return ok ? workerClient() : inlineClient();
}
