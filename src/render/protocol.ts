import type { Settings } from "../types";

export type Request =
  | { type: "image"; id: number; bitmap: ImageBitmap | null; key: string }
  | { type: "preview"; id: number; settings: Settings; k: number }
  | { type: "png"; id: number; settings: Settings }
  | { type: "svg"; id: number; settings: Settings };

export interface PreviewResult { bitmap: ImageBitmap; vector: boolean; empty: boolean; why: string; ms: number }

export type Response =
  | { type: "ok"; id: number }
  | ({ type: "preview"; id: number } & PreviewResult)
  | { type: "file"; id: number; blob: Blob }
  | { type: "error"; id: number; message: string };
