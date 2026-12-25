import type { Settings } from "../types";
import type { VideoFormat } from "./export";

export type Request =
  | { type: "image"; id: number; bitmap: ImageBitmap | null; key: string }
  /** A still, or with `t` the motion frame at t seconds. */
  | { type: "preview"; id: number; settings: Settings; k: number; t?: number }
  | { type: "png"; id: number; settings: Settings }
  | { type: "svg"; id: number; settings: Settings }
  | { type: "video"; id: number; settings: Settings; format: VideoFormat }
  | { type: "frames"; id: number; settings: Settings };

export interface PreviewResult { bitmap: ImageBitmap; vector: boolean; empty: boolean; why: string; ms: number }
export interface FileResult { blob: Blob; w?: number; h?: number }

export type Response =
  | { type: "ok"; id: number }
  | ({ type: "preview"; id: number } & PreviewResult)
  | ({ type: "file"; id: number } & FileResult)
  | { type: "progress"; id: number; done: number }
  | { type: "error"; id: number; message: string };
