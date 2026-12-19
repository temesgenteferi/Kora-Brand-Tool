// One interface for the page: a worker where the browser supports OffscreenCanvas, the page itself otherwise.
import { Renderer, toSVG } from "./core";
import type { Settings } from "../types";
import type { PreviewResult, Request, Response } from "./protocol";

export interface RenderClient {
  setImage(bitmap: ImageBitmap | null, key: string): Promise<void>;
  preview(s: Settings, k: number): Promise<PreviewResult>;
  png(s: Settings): Promise<Blob>;
  svg(s: Settings): Promise<Blob>;
}

type DistributiveOmit<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never;

function workerClient(): RenderClient {
  const w = new Worker(new URL("./worker.ts", import.meta.url), { type: "module" });
  let next = 1;
  const waiting = new Map<number, { ok: (v: Response) => void; no: (e: Error) => void }>();
  w.onmessage = (e: MessageEvent<Response>) => {
    const p = waiting.get(e.data.id);
    if (!p) return;
    waiting.delete(e.data.id);
    if (e.data.type === "error") p.no(new Error(e.data.message)); else p.ok(e.data);
  };
  const send = (req: DistributiveOmit<Request, "id">, transfer: Transferable[] = []) =>
    new Promise<Response>((ok, no) => {
      const id = next++;
      waiting.set(id, { ok, no });
      w.postMessage({ ...req, id } as Request, transfer);
    });
  return {
    async setImage(bitmap, key) { await send({ type: "image", bitmap, key }, bitmap ? [bitmap] : []); },
    async preview(settings, k) { return (await send({ type: "preview", settings, k })) as Response & PreviewResult; },
    async png(settings) { return ((await send({ type: "png", settings })) as { blob: Blob }).blob; },
    async svg(settings) { return ((await send({ type: "svg", settings })) as { blob: Blob }).blob; },
  };
}

function inlineClient(): RenderClient {
  const make = (w: number, h: number) => Object.assign(document.createElement("canvas"), { width: w, height: h });
  const r = new Renderer(make);
  return {
    async setImage(bitmap, key) { r.setUpload(bitmap, key); },
    async preview(s, k) {
      const t0 = performance.now(), layer = r.build(s), c = r.render(s, k);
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
  };
}

export function createClient(): RenderClient {
  const ok = typeof Worker !== "undefined" && typeof OffscreenCanvas !== "undefined" && "transferToImageBitmap" in OffscreenCanvas.prototype;
  return ok ? workerClient() : inlineClient();
}
