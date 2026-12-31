import "@fontsource/geist/400.css";
import "@fontsource/geist/500.css";
import "@fontsource/geist-mono/400.css";
import "@fontsource/geist-mono/500.css";
import "@fontsource-variable/source-serif-4";
import "./style.css";
import { brand, DEFAULTS, dims, merge, pairOf, type Settings } from "./types";
import { createClient } from "./render/client";
import { motionLength, MOTION_MAX_SCALE } from "./render/motion";
import type { VideoFormat } from "./render/export";
import { readLink, writeLink, saveLocal, loadLocal } from "./state";

/* ---------- controls, described once ---------- */
interface Ctl { k: string; l: string; min: number; max: number; step: number; u: string }
const R = (k: string, l: string, min: number, max: number, step: number, u = ""): Ctl => ({ k, l, min, max, step, u });
const CTL = {
  src: [R("src.zoom", "Zoom", 0.3, 4, 0.01, "×"), R("src.contrast", "Contrast", 0.3, 6, 0.01), R("src.blur", "Softness", 0, 80, 1, "px")],
  pixel: [R("pixel.block", "Block size", 2, 80, 1, "px"), R("pixel.levels", "Tones", 2, 32, 1), R("pixel.grain", "Grain size", 1, 4, 1, "px")],
  dither: [R("dither.dot", "Dot size", 1, 8, 1, "px")],
};
const PATTERNS = [["atkinson", "Atkinson"], ["floyd", "Floyd–Steinberg"], ["bayer", "Ordered"], ["noise", "Random"]];
const ALL = Object.values(CTL).flat();
const SOURCES = [{ id: "upload", name: "Your image" }, { id: "symbol", name: `${brand.name[0]} symbol` }];
const LOOKS = [{ id: "grain", name: "Grain" }, { id: "flat", name: "Flat" }, { id: "dither", name: "Dither" }];
const MODES = [{ id: "still", name: "Still" }, { id: "motion", name: "Motion" }];
const MOTIONS = [{ id: "reveal", name: "Reveal" }, { id: "grain", name: "Live grain" }];
const SCALES = [{ id: "1", name: "1×" }, { id: "2", name: "2×" }, { id: "3", name: "3×" }];
const MAX_PIXELS = 16.7e6; // above this some browsers refuse to make the canvas

/* ---------- state ---------- */
let S: Settings = merge(DEFAULTS, readLink() ?? loadLocal() ?? {});
let hasUpload = false, imageRatio = 1;

/** Dither draws fine detail, so a photo starts sharp there; blocks average better from a slightly soft one. */
function photoBlur(style: Settings["style"]) { return style === "dither" ? 0 : 6; }

/** Each source keeps its own crop and contrast, so switching back and forth loses nothing. */
const startCrops = (): Record<Settings["source"], Settings["src"]> => ({
  symbol: { ...DEFAULTS.src },
  upload: { ...DEFAULTS.src, zoom: 1, fx: 0.5, fy: 0.5, contrast: 1.25, blur: photoBlur(S.style) },
});
let crops = startCrops();
crops[S.source] = S.src;
function setSource(to: Settings["source"]) { crops[S.source] = S.src; S.source = to; S.src = crops[to]; }
if (S.source === "upload") setSource("symbol"); // the image itself is never saved

/** What the panel doesn't offer is decided here, for every asset. */
function settle() {
  const P = pairOf(S), photo = S.source === "upload";
  S.src.bright = 0;
  S.src.invert = photo && lightness(P.ink) > lightness(P.ground); // light ink would print a photo as a negative
  if (photo) S.src.zoom = Math.max(1, S.src.zoom);
  S.tile.on = false;
  S.motion.hold = 1.5;
  S.motion.duration = Math.min(8, Math.max(2, Math.round(S.motion.duration)));
}
const lightness = (hex: string) => [1, 3, 5].reduce((n, i, j) => n + parseInt(hex.slice(i, i + 2), 16) * [0.2126, 0.7152, 0.0722][j], 0);
const look = () => (S.style === "dither" ? "dither" : S.pixel.tone === "tint" ? "flat" : "grain");

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const get = (k: string): unknown => k.split(".").reduce<any>((o, p) => o[p], S);
const set = (k: string, v: unknown) => { const p = k.split("."); p.slice(0, -1).reduce<any>((o, q) => o[q], S)[p.at(-1)!] = v; };
const defOf = (k: string): unknown => k.split(".").reduce<any>((o, p) => o[p], { ...DEFAULTS, src: startCrops()[S.source] });
const cid = (k: string) => "c-" + k.replace(".", "-");
const fmt = (c: Ctl, v: number) => v.toFixed(c.step >= 1 ? 0 : c.step >= 0.1 ? 1 : c.step >= 0.01 ? 2 : 3) + c.u;
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

function toast(msg: string) {
  const t = $("toast");
  t.textContent = msg; t.classList.add("on");
  clearTimeout((toast as any).h); (toast as any).h = setTimeout(() => t.classList.remove("on"), 2200);
}

/* ---------- build the panel ---------- */
function ctlHTML(c: Ctl): string {
  const id = cid(c.k);
  return `<div class="ctl"><label for="${id}">${c.l}</label><input type="range" id="${id}" min="${c.min}" max="${c.max}" step="${c.step}" title="Double-click to reset"><output id="${id}-o"></output></div>`;
}
function chips(el: string, name: string, list: { id: string; name: string; ink?: string; ground?: string }[]) {
  $(el).innerHTML = list.map((x) => x.ink
    // colour pairs: the swatch is the button; the name is for screen readers and the hover tip
    ? `<label title="${esc(x.name)}"><input type="radio" name="${name}" id="${name}-${x.id}" value="${x.id}" aria-label="${esc(x.name)}"><span class="sw"><i style="background:${x.ink}"></i><i style="background:${x.ground}"></i></span></label>`
    : `<label><input type="radio" name="${name}" id="${name}-${x.id}" value="${x.id}"><span>${esc(x.name)}</span></label>`).join("");
}
const onPick = (name: string, fn: (v: string) => void) =>
  document.querySelectorAll<HTMLInputElement>(`input[name=${name}]`).forEach((r) => r.addEventListener("change", () => { fn(r.value); changed(); }));
function buildUI() {
  document.title = brand.title;
  $("tagline").textContent = brand.tagline;
  $("mark-path").setAttribute("d", brand.symbol.path);
  chips("g-source", "source", SOURCES); chips("g-look", "look", LOOKS); chips("g-pair", "pair", brand.pairs);
  chips("g-mode", "mode", MODES); chips("g-mtype", "mtype", MOTIONS); chips("g-scale", "scale", SCALES);
  $("format").innerHTML = brand.formats.map((f) => `<option value="${f.id}">${esc(f.name)}</option>`).join("");
  $("c-src").innerHTML = CTL.src.map(ctlHTML).join("");
  const pattern = `<div class="ctl pick"><label for="algo">Pattern</label><span class="sel"><select id="algo">${PATTERNS.map(([v, n]) => `<option value="${v}">${n}</option>`).join("")}</select></span></div>`;
  $("c-style").innerHTML = (["pixel", "dither"] as const).map((s) => `<div data-style="${s}">${CTL[s].map(ctlHTML).join("")}${s === "dither" ? pattern : ""}</div>`).join("");
  $("length").innerHTML = [2, 3, 4, 5, 6, 7, 8].map((n) => `<option value="${n}">${n} s</option>`).join("");

  for (const c of ALL) {
    const el = $<HTMLInputElement>(cid(c.k));
    el.addEventListener("input", () => { set(c.k, +el.value); changed(); });
    el.addEventListener("dblclick", () => { set(c.k, defOf(c.k)); changed(); });
  }
  onPick("source", (v) => setSource(v as Settings["source"]));
  onPick("look", (v) => {
    const was = photoBlur(S.style);
    S.style = v === "dither" ? "dither" : "pixel"; if (v !== "dither") S.pixel.tone = v === "flat" ? "tint" : "grain";
    if (S.source === "upload" && S.src.blur === was) S.src.blur = photoBlur(S.style); // untouched: follow the style
  });
  onPick("pair", (v) => { S.pair = v; });
  onPick("scale", (v) => { S.scale = +v as Settings["scale"]; });
  onPick("mode", (v) => { S.motion.on = v === "motion"; playT = 0; setPlaying(S.motion.on && !REDUCED_MOTION); });
  onPick("mtype", (v) => { S.motion.type = v as Settings["motion"]["type"]; playT = 0; if (playing) setPlaying(true); });
  $<HTMLSelectElement>("format").addEventListener("change", (e) => { S.format = (e.target as HTMLSelectElement).value; changed(); });
  $<HTMLSelectElement>("fps").addEventListener("change", (e) => { S.motion.fps = +(e.target as HTMLSelectElement).value; changed(); });
  $<HTMLSelectElement>("length").addEventListener("change", (e) => { S.motion.duration = +(e.target as HTMLSelectElement).value; changed(); });
  $<HTMLSelectElement>("algo").addEventListener("change", (e) => { S.dither.algo = (e.target as HTMLSelectElement).value as Settings["dither"]["algo"]; changed(); });
  $("b-loop").addEventListener("click", () => { S.motion.loop = !S.motion.loop; changed(); });
}
function syncUI() {
  $<HTMLInputElement>(cid("src.zoom")).min = S.source === "upload" ? "1" : "0.3";
  for (const c of ALL) {
    const el = $<HTMLInputElement>(cid(c.k)), v = get(c.k) as number;
    el.value = String(v);
    $(cid(c.k) + "-o").textContent = fmt(c, v);
    el.style.setProperty("--p", `${(((v - +el.min) / (c.max - +el.min)) * 100).toFixed(2)}%`);
  }
  const mo = S.motion.on, picked = { source: S.source, look: look(), pair: pairOf(S).id, mode: mo ? "motion" : "still", mtype: S.motion.type };
  for (const [n, v] of Object.entries(picked)) $<HTMLInputElement>(`${n}-${v}`).checked = true;
  $<HTMLSelectElement>("format").value = S.format;
  $<HTMLSelectElement>("fps").value = String(S.motion.fps);
  $<HTMLSelectElement>("length").value = String(S.motion.duration);
  $<HTMLSelectElement>("algo").value = S.dither.algo;
  $(cid("pixel.grain")).closest<HTMLElement>(".ctl")!.hidden = look() !== "grain";
  $("b-loop").setAttribute("aria-pressed", String(S.motion.loop));
  document.querySelectorAll<HTMLElement>("[data-style]").forEach((d) => (d.hidden = d.dataset.style !== S.style));
  const waiting = S.source === "upload" && !hasUpload;
  $("drop").hidden = S.source !== "upload" || waiting;
  $("empty").hidden = !waiting; out.hidden = waiting; $("hint").hidden = waiting;
  $("player").hidden = !mo;
  document.querySelectorAll<HTMLElement>("[data-mode]").forEach((b) => (b.hidden = b.dataset.mode !== (mo ? "motion" : "still")));
  if (look() !== "flat") $("b-svg").hidden = true; // only flat tints are shapes

  const { W, H } = dims(S);
  for (const s of [1, 2, 3]) $<HTMLInputElement>(`scale-${s}`).disabled = W * s * H * s > MAX_PIXELS || (mo && s > MOTION_MAX_SCALE);
  while (S.scale > 1 && $<HTMLInputElement>(`scale-${S.scale}`).disabled) S.scale = (S.scale - 1) as Settings["scale"];
  $<HTMLInputElement>(`scale-${S.scale}`).checked = true;
}

/* ---------- motion player ---------- */
const REDUCED_MOTION = matchMedia("(prefers-reduced-motion: reduce)").matches;
let playing = false, playT = 0, playStart = 0;
function setPlaying(on: boolean) {
  playing = on;
  const b = $("b-play");
  b.classList.toggle("on", on);
  b.setAttribute("aria-label", on ? "Pause" : "Play");
  if (on) {
    if (playT >= motionLength(S) - 0.01) playT = 0;
    playStart = performance.now() - playT * 1000;
    requestAnimationFrame(tick);
  }
}
async function tick() {
  if (!playing || !S.motion.on) return;
  const len = motionLength(S);
  let t = (performance.now() - playStart) / 1000;
  if (t >= len) {
    if (S.motion.loop) { playStart = performance.now(); t = 0; }
    else { playT = len; setPlaying(false); render(); return; }
  }
  playT = t;
  await render();
  if (playing) requestAnimationFrame(tick);
}
function showTime() {
  const len = motionLength(S);
  $<HTMLInputElement>("scrub").value = String(len ? playT / len : 0);
  $<HTMLInputElement>("scrub").style.setProperty("--p", `${((len ? playT / len : 0) * 100).toFixed(2)}%`);
  $("time").textContent = `${playT.toFixed(1)} / ${len.toFixed(1)} s`;
}

/* ---------- preview: one render at a time, always the latest settings ---------- */
const client = createClient();
const out = $<HTMLCanvasElement>("out"), octx = out.getContext("bitmaprenderer")!;
let busy = false, again = false;
async function render() {
  if (busy) { again = true; return; }
  busy = true;
  try {
    do {
      again = false;
      const { W, H } = dims(S), k = Math.min(1, 1600 / Math.max(W, H)), s = structuredClone(S);
      const r = await client.preview(s, k, s.motion.on ? playT : undefined);
      if (out.width !== r.bitmap.width || out.height !== r.bitmap.height) { out.width = r.bitmap.width; out.height = r.bitmap.height; }
      octx.transferFromImageBitmap(r.bitmap);
      if (s.motion.on) {
        const kv = Math.min(s.scale, MOTION_MAX_SCALE);
        $("info").textContent = `${W * kv} × ${Math.floor((H * kv) / 2) * 2}`;
        for (const id of ["b-mp4", "b-webm", "b-frames"]) $<HTMLButtonElement>(id).disabled = r.empty || exporting;
        showTime();
      } else {
        $("info").textContent = `${W * s.scale} × ${H * s.scale}`;
        for (const id of ["b-png", "b-copy"]) $<HTMLButtonElement>(id).disabled = r.empty;
        $<HTMLButtonElement>("b-svg").disabled = r.empty || !r.vector;
        $("b-svg").title = r.why;
      }
    } while (again);
  } catch (e) {
    toast("Couldn't draw that: " + (e as Error).message);
  } finally { busy = false; }
}
/* ---------- move the image by dragging the preview, or with the arrow keys ---------- */
function moveBy(dx: number, dy: number) { // in parts of the preview's width and height
  const { W, H } = dims(S), ar = W / H, sar = S.source === "upload" ? imageRatio : 1, z = S.src.zoom;
  const cw = sar > ar ? ar / (z * sar) : 1 / z, ch = sar > ar ? 1 / z : sar / (z * ar); // the crop, in parts of the source
  const hold = (v: number, c: number) => S.source === "upload" ? (c >= 1 ? 0.5 : Math.min(1 - c / 2, Math.max(c / 2, v))) : Math.min(1.5, Math.max(-0.5, v));
  S.src.fx = hold(S.src.fx - dx * cw, cw);
  S.src.fy = hold(S.src.fy - dy * ch, ch);
  changed();
}
out.addEventListener("pointerdown", (e) => {
  if (e.button) return;
  out.setPointerCapture(e.pointerId);
  let x = e.clientX, y = e.clientY;
  const move = (m: PointerEvent) => {
    const r = out.getBoundingClientRect();
    moveBy((m.clientX - x) / r.width, (m.clientY - y) / r.height);
    x = m.clientX; y = m.clientY;
  };
  out.addEventListener("pointermove", move);
  out.addEventListener("lostpointercapture", () => out.removeEventListener("pointermove", move), { once: true });
});
out.addEventListener("dblclick", () => { const d = startCrops()[S.source]; S.src.fx = d.fx; S.src.fy = d.fy; changed(); });
out.addEventListener("keydown", (e) => {
  const d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
  if (!d) return;
  e.preventDefault();
  moveBy(d[0] * 0.02, d[1] * 0.02);
});

let linkTimer = 0;
function changed() {
  settle(); syncUI(); saveLocal(S); render();
  clearTimeout(linkTimer); linkTimer = window.setTimeout(() => history.replaceState(null, "", writeLink(S)), 400);
}

/* ---------- files ---------- */
const slug = () => `${brand.fileprefix}-${look()}-${S.pair}-${S.format}`;
function download(name: string, blob: Blob) {
  const url = URL.createObjectURL(blob), a = Object.assign(document.createElement("a"), { href: url, download: name });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
  toast("Downloading " + name);
}
async function withBusy(btn: HTMLButtonElement, label: string, fn: () => Promise<void>) {
  const was = btn.textContent; btn.disabled = true; btn.textContent = label;
  try { await fn(); } catch (e) { toast((e as Error).message); } finally { btn.textContent = was; btn.disabled = false; }
}
$<HTMLButtonElement>("b-png").addEventListener("click", (e) => withBusy(e.currentTarget as HTMLButtonElement, "Rendering…", async () => {
  const { W, H } = dims(S), s = structuredClone(S);
  download(`${slug()}-${W * s.scale}x${H * s.scale}.png`, await client.png(s));
}));
$<HTMLButtonElement>("b-copy").addEventListener("click", (e) => withBusy(e.currentTarget as HTMLButtonElement, "Copying…", async () => {
  // the promise goes in as it is: Safari only allows the clipboard straight from the click
  try { await navigator.clipboard.write([new ClipboardItem({ "image/png": client.png(structuredClone(S)) })]); }
  catch { throw new Error("This browser can't copy images: download the PNG"); }
  toast("Image copied");
}));
$<HTMLButtonElement>("b-svg").addEventListener("click", (e) => withBusy(e.currentTarget as HTMLButtonElement, "Rendering…", async () => {
  download(`${slug()}.svg`, await client.svg(structuredClone(S)));
}));
let exporting = false;
async function exportMotion(btn: HTMLButtonElement, kind: VideoFormat | "frames") {
  const was = btn.textContent, s = structuredClone(S), buttons = ["b-mp4", "b-webm", "b-frames"].map((id) => $<HTMLButtonElement>(id));
  exporting = true; setPlaying(false);
  buttons.forEach((b) => (b.disabled = true));
  const progress = (d: number) => (btn.textContent = `Rendering ${Math.round(d * 100)}%`);
  progress(0);
  try {
    const r = kind === "frames" ? await client.frames(s, progress) : await client.video(s, kind, progress);
    const ext = kind === "frames" ? "zip" : kind, tail = kind === "frames" ? "-frames" : "";
    download(`${slug()}-${s.motion.type}-${r.w}x${r.h}${tail}.${ext}`, r.blob);
  } catch (e) { toast((e as Error).message); }
  finally { exporting = false; btn.textContent = was; buttons.forEach((b) => (b.disabled = false)); }
}
$<HTMLButtonElement>("b-mp4").addEventListener("click", (e) => exportMotion(e.currentTarget as HTMLButtonElement, "mp4"));
$<HTMLButtonElement>("b-webm").addEventListener("click", (e) => exportMotion(e.currentTarget as HTMLButtonElement, "webm"));
$<HTMLButtonElement>("b-frames").addEventListener("click", (e) => exportMotion(e.currentTarget as HTMLButtonElement, "frames"));
$("b-play").addEventListener("click", () => setPlaying(!playing));
$<HTMLInputElement>("scrub").addEventListener("input", (e) => {
  setPlaying(false);
  playT = +(e.target as HTMLInputElement).value * motionLength(S);
  render();
});

$("b-link").addEventListener("click", async () => {
  const url = location.origin + location.pathname + writeLink(S);
  try { await navigator.clipboard.writeText(url); toast("Link copied"); } catch { toast("Couldn't copy here: the link is in the address bar"); }
});
$("b-reset").addEventListener("click", () => { setPlaying(false); playT = 0; S = structuredClone(DEFAULTS); crops = startCrops(); crops[S.source] = S.src; changed(); toast("Back to the default"); });

async function loadImage(file: File | undefined) {
  if (!file || !file.type.startsWith("image/")) { toast("Choose an image file"); return; }
  try {
    const bmp = await createImageBitmap(file);
    $("file-name").textContent = file.name;
    imageRatio = bmp.width / bmp.height;
    await client.setImage(bmp, `${file.name}:${file.size}:${file.lastModified}`);
    hasUpload = true;
    if (S.source !== "upload") setSource("upload");
    changed();
  } catch { toast("That image couldn't be read"); }
}
$<HTMLInputElement>("file").addEventListener("change", (e) => loadImage((e.target as HTMLInputElement).files?.[0]));
for (const id of ["drop", "empty"]) $(id).addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); $("file").click(); } });
const view = document.querySelector("main")!;
for (const t of ["dragenter", "dragover"]) document.addEventListener(t, (e) => { e.preventDefault(); view.classList.add("on"); });
for (const t of ["dragleave", "drop"]) document.addEventListener(t, (e) => { e.preventDefault(); view.classList.remove("on"); });
document.addEventListener("drop", (e) => loadImage((e as DragEvent).dataTransfer?.files[0]));
document.addEventListener("paste", (e) => { const f = [...(e.clipboardData?.files ?? [])].find((x) => x.type.startsWith("image/")); if (f) loadImage(f); });

/* ---------- start ---------- */
buildUI();
changed();
if (S.motion.on && !REDUCED_MOTION) setPlaying(true);
document.fonts?.ready.then(() => render());
if ("serviceWorker" in navigator && import.meta.env.PROD) navigator.serviceWorker.register("./sw.js").catch(() => {});
