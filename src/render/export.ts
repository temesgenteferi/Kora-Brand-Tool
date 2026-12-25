// Motion exports: video through the browser's own encoder (WebCodecs, packaged by Mediabunny),
// and PNG frames in a ZIP for editing tools.
import { BufferTarget, CanvasSource, Mp4OutputFormat, Output, WebMOutputFormat, canEncodeVideo } from "mediabunny";
import { zipSync } from "fflate";
import { dims, type Settings } from "../types";
import { motionLength, MOTION_MAX_SCALE } from "./motion";
import type { AnyCanvas, Renderer } from "./core";

export type VideoFormat = "mp4" | "webm";
type Progress = (done: number) => void;

const even = (v: number) => Math.max(2, Math.floor(v / 2) * 2);

function size(s: Settings, k: number) {
  const { W, H } = dims(s);
  return { w: even(Math.round(W * k)), h: even(Math.round(H * k)) };
}

async function toPng(c: AnyCanvas): Promise<Blob> {
  if ("convertToBlob" in c) return c.convertToBlob({ type: "image/png" });
  const b = await new Promise<Blob | null>((ok) => (c as HTMLCanvasElement).toBlob(ok, "image/png"));
  if (!b) throw new Error("That frame is too large for this browser");
  return b;
}

export async function encodeVideo(r: Renderer, make: (w: number, h: number) => AnyCanvas, s: Settings, format: VideoFormat, progress: Progress) {
  const codec = format === "mp4" ? "avc" : "vp9";
  let k = Math.min(s.scale, MOTION_MAX_SCALE), { w, h } = size(s, k);
  if (typeof VideoEncoder === "undefined") throw new Error("This browser can't make video: try Chrome, Edge or Safari 26");
  if (!(await canEncodeVideo(codec, { width: w, height: h }))) {
    k = 1; ({ w, h } = size(s, k));
    if (!(await canEncodeVideo(codec, { width: w, height: h }))) throw new Error(`This browser can't make ${format.toUpperCase()} at this size`);
  }
  const fps = s.motion.fps, frames = Math.max(1, Math.round(motionLength(s) * fps));
  const canvas = make(w, h);
  const output = new Output({
    format: format === "mp4" ? new Mp4OutputFormat({ fastStart: "in-memory" }) : new WebMOutputFormat(),
    target: new BufferTarget(),
  });
  // grain is fine detail: give it a generous bitrate so it doesn't smear
  const source = new CanvasSource(canvas, { codec, bitrate: Math.min(60e6, Math.round(w * h * fps * 0.25)), keyFrameInterval: 1 });
  output.addVideoTrack(source, { frameRate: fps });
  await output.start();
  for (let i = 0; i < frames; i++) {
    r.drawFrame(canvas, s, i / fps, k);
    await source.add(i / fps, 1 / fps);
    progress((i + 1) / frames);
  }
  await output.finalize();
  const buffer = (output.target as BufferTarget).buffer!;
  return { blob: new Blob([buffer], { type: format === "mp4" ? "video/mp4" : "video/webm" }), w, h };
}

export async function encodeFrames(r: Renderer, make: (w: number, h: number) => AnyCanvas, s: Settings, progress: Progress) {
  const k = Math.min(s.scale, MOTION_MAX_SCALE), { w, h } = size(s, k);
  const fps = s.motion.fps, frames = Math.max(1, Math.round(motionLength(s) * fps));
  const canvas = make(w, h), files: Record<string, Uint8Array> = {}, pad = String(frames).length;
  for (let i = 0; i < frames; i++) {
    r.drawFrame(canvas, s, i / fps, k);
    files[`frame-${String(i + 1).padStart(Math.max(4, pad), "0")}.png`] = new Uint8Array(await (await toPng(canvas)).arrayBuffer());
    progress(((i + 1) / frames) * 0.95);
  }
  files["README.txt"] = new TextEncoder().encode(`${frames} frames, ${w} x ${h} px, ${fps} fps. Import as an image sequence at ${fps} fps.\n`);
  const zip = zipSync(files, { level: 0 }); // PNGs are already compressed
  progress(1);
  return { blob: new Blob([zip as Uint8Array<ArrayBuffer>], { type: "application/zip" }), w, h };
}
