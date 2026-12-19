import "@fontsource/geist/400.css";
import "@fontsource/geist/500.css";
import "@fontsource/geist-mono/400.css";
import "@fontsource/geist-mono/500.css";
import "@fontsource-variable/source-serif-4";
import "./style.css";
import { brand, DEFAULTS, dims, merge, type Settings } from "./types";
import { createClient } from "./render/client";
import { readLink, writeLink, saveLocal, loadLocal } from "./state";

/* ---------- controls, described once ---------- */
type Ctl =
  | { t: "r"; k: string; l: string; min: number; max: number; step: number; u?: string }
  | { t: "s"; k: string; l: string; o: [string, string][] }
  | { t: "c"; k: string; l: string };
const R = (k: string, l: string, min: number, max: number, step: number, u = ""): Ctl => ({ t: "r", k, l, min, max, step, u });
const CTL: Record<"src" | "pixel" | "dither" | "tile", Ctl[]> = {
  src: [
    R("src.zoom", "Zoom", 0.3, 4, 0.01, "×"), R("src.fx", "Focus across", -0.5, 1.5, 0.005), R("src.fy", "Focus down", -0.5, 1.5, 0.005),
    R("src.blur", "Softness", 0, 80, 1, "px"), R("src.contrast", "Contrast", 0.3, 3, 0.01), R("src.bright", "Brightness", -0.5, 0.5, 0.01),
    { t: "c", k: "src.invert", l: "Invert light and dark" },
  ],
  pixel: [
    R("pixel.block", "Block size", 4, 80, 1, "px"), R("pixel.levels", "Tones", 2, 8, 1),
    { t: "s", k: "pixel.tone", l: "Fill", o: [["grain", "Grain"], ["tint", "Flat tints (SVG)"]] }, R("pixel.grain", "Grain size", 1, 4, 1, "px"),
  ],
  dither: [
    R("dither.dot", "Dot size", 1, 8, 1, "px"),
    { t: "s", k: "dither.algo", l: "Method", o: [["atkinson", "Atkinson"], ["floyd", "Floyd–Steinberg"], ["bayer", "Ordered"], ["noise", "Random"]] },
  ],
  tile: [
    { t: "c", k: "tile.on", l: "Show the symbol tile" }, R("tile.size", "Size", 5, 80, 1, "%"),
    { t: "s", k: "tile.fill", l: "Fill", o: [["primary", `${brand.name} green`], ["ink", "Ink colour"], ["ground", "Ground colour"], ["none", "Symbol only"]] },
    { t: "c", k: "tile.outline", l: "Outline" }, R("tile.cx", "Across", 0, 1, 0.005), R("tile.cy", "Down", 0, 1, 0.005),
  ],
};
const ALL = Object.values(CTL).flat();
const SOURCES = [{ id: "upload", name: "Your image" }, { id: "symbol", name: `${brand.name[0]} symbol` }];
const STYLES = [{ id: "pixel", name: "Pixel & grain" }, { id: "dither", name: "Dither" }];
const SCALES = [{ id: "1", name: "1×" }, { id: "2", name: "2×" }, { id: "3", name: "3×" }];
const MAX_PIXELS = 16.7e6; // above this some browsers refuse to make the canvas

/* ---------- state ---------- */
let S: Settings = merge(DEFAULTS, readLink() ?? loadLocal() ?? {});
let hasUpload = false;
if (S.source === "upload") S.source = "symbol";

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const get = (k: string): unknown => k.split(".").reduce<any>((o, p) => o[p], S);
const set = (k: string, v: unknown) => { const p = k.split("."); p.slice(0, -1).reduce<any>((o, q) => o[q], S)[p.at(-1)!] = v; };
const defOf = (k: string): unknown => k.split(".").reduce<any>((o, p) => o[p], DEFAULTS);
const cid = (k: string) => "c-" + k.replace(".", "-");
const fmt = (c: Extract<Ctl, { t: "r" }>, v: number) => (c.step >= 1 ? String(Math.round(v)) : v.toFixed(c.step < 0.01 ? 3 : 2)) + (c.u ?? "");
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

function toast(msg: string) {
  const t = $("toast");
  t.textContent = msg; t.classList.add("on");
  clearTimeout((toast as any).h); (toast as any).h = setTimeout(() => t.classList.remove("on"), 2200);
}

/* ---------- build the panel ---------- */
function ctlHTML(c: Ctl): string {
  const id = cid(c.k);
  if (c.t === "r") return `<div class="ctl"><div class="row"><label for="${id}">${c.l}</label><output id="${id}-o"></output></div><input type="range" id="${id}" min="${c.min}" max="${c.max}" step="${c.step}" title="Double-click to reset"></div>`;
  if (c.t === "s") return `<div class="ctl"><label for="${id}" class="row">${c.l}</label><select id="${id}">${c.o.map(([v, n]) => `<option value="${v}">${esc(n)}</option>`).join("")}</select></div>`;
  return `<label class="ck"><input type="checkbox" id="${id}">${c.l}</label>`;
}
function chips(el: string, name: string, list: { id: string; name: string; ink?: string; ground?: string }[]) {
  $(el).innerHTML = list.map((x) => `<label><input type="radio" name="${name}" id="${name}-${x.id}" value="${x.id}"><span>${x.ink ? `<i class="sw"><i style="background:${x.ink}"></i><i style="background:${x.ground}"></i></i>` : ""}${esc(x.name)}</span></label>`).join("");
}
function buildUI() {
  document.title = brand.title;
  $("tagline").textContent = brand.tagline;
  $("mark-path").setAttribute("d", brand.symbol.path);
  $("presets").innerHTML = brand.presets.map((p, i) => `<button data-p="${i}">${esc(p.name)}</button>`).join("");
  chips("g-source", "source", SOURCES); chips("g-style", "style", STYLES); chips("g-pair", "pair", brand.pairs);
  chips("g-format", "format", brand.formats); chips("g-scale", "scale", SCALES);
  $("c-src").innerHTML = CTL.src.map(ctlHTML).join("");
  $("c-style").innerHTML = (["pixel", "dither"] as const).map((s) => `<div data-style="${s}">${CTL[s].map(ctlHTML).join("")}</div>`).join("");
  $("c-tile").innerHTML = CTL.tile.map(ctlHTML).join("");

  for (const c of ALL) {
    const el = $<HTMLInputElement>(cid(c.k));
    el.addEventListener(c.t === "r" ? "input" : "change", () => {
      set(c.k, c.t === "r" ? +el.value : c.t === "c" ? el.checked : el.value);
      changed();
    });
    if (c.t === "r") el.addEventListener("dblclick", () => { set(c.k, defOf(c.k)); changed(); });
  }
  for (const name of ["source", "style", "pair", "format", "scale"] as const) {
    document.querySelectorAll<HTMLInputElement>(`input[name=${name}]`).forEach((r) =>
      r.addEventListener("change", () => { (S as any)[name] = name === "scale" ? +r.value : r.value; changed(); }));
  }
  $("presets").addEventListener("click", (e) => {
    const b = (e.target as HTMLElement).closest<HTMLButtonElement>("button");
    if (!b) return;
    const p = brand.presets[+b.dataset.p!];
    S = merge(S, p.settings);
    changed();
    toast(S.source === "upload" && !hasUpload ? "Now drop in a photo" : "Preset applied");
  });
}
function syncUI() {
  for (const c of ALL) {
    const el = $<HTMLInputElement>(cid(c.k)), v = get(c.k);
    if (c.t === "c") el.checked = !!v; else el.value = String(v);
    if (c.t === "r") $(cid(c.k) + "-o").textContent = fmt(c, v as number);
  }
  for (const n of ["source", "style", "pair", "format", "scale"] as const) {
    const r = document.getElementById(`${n}-${S[n]}`) as HTMLInputElement | null;
    if (r) r.checked = true;
  }
  document.querySelectorAll<HTMLElement>("[data-style]").forEach((d) => (d.hidden = d.dataset.style !== S.style));
  $("upload-box").hidden = S.source !== "upload";
  const { W, H } = dims(S);
  for (const s of [1, 2, 3]) $<HTMLInputElement>(`scale-${s}`).disabled = W * s * H * s > MAX_PIXELS;
  if ($<HTMLInputElement>(`scale-${S.scale}`).disabled) { S.scale = 1; $<HTMLInputElement>("scale-1").checked = true; }
  $("c-pixel-grain").closest<HTMLElement>(".ctl")!.hidden = S.pixel.tone !== "grain";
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
      const r = await client.preview(s, k);
      out.width = r.bitmap.width; out.height = r.bitmap.height;
      octx.transferFromImageBitmap(r.bitmap);
      $("info").textContent = `${W * s.scale} × ${H * s.scale} px · ${Math.round(r.ms)} ms`;
      $<HTMLButtonElement>("b-png").disabled = r.empty;
      $<HTMLButtonElement>("b-svg").disabled = r.empty || !r.vector;
      $("svgnote").textContent = r.empty ? "" : r.vector ? "SVG keeps every shape editable, at any size." : r.why;
    } while (again);
  } catch (e) {
    toast("Couldn't draw that: " + (e as Error).message);
  } finally { busy = false; }
}
let linkTimer = 0;
function changed() {
  syncUI(); saveLocal(S); render();
  clearTimeout(linkTimer); linkTimer = window.setTimeout(() => history.replaceState(null, "", writeLink(S)), 400);
}

/* ---------- files ---------- */
const slug = () => `${brand.fileprefix}-${S.style}-${S.pair}-${S.format}`;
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
$<HTMLButtonElement>("b-svg").addEventListener("click", (e) => withBusy(e.currentTarget as HTMLButtonElement, "Rendering…", async () => {
  download(`${slug()}.svg`, await client.svg(structuredClone(S)));
}));
const settingsJSON = () => JSON.stringify({ app: "kora-asset-generator", ...S }, null, 2);
$("b-json").addEventListener("click", () => download(`${slug()}-settings.json`, new Blob([settingsJSON()], { type: "application/json" })));
$("b-link").addEventListener("click", async () => {
  const url = location.origin + location.pathname + writeLink(S);
  try { await navigator.clipboard.writeText(url); toast("Link copied"); } catch { toast("Couldn't copy here: the link is in the address bar"); }
});
$("b-load").addEventListener("click", () => $("jsonfile").click());
$<HTMLInputElement>("jsonfile").addEventListener("change", async (e) => {
  const input = e.target as HTMLInputElement, f = input.files?.[0];
  if (!f) return;
  try {
    const d = JSON.parse(await f.text());
    if (d.app !== "kora-asset-generator") throw new Error();
    S = merge(DEFAULTS, d);
    if (S.source === "upload" && !hasUpload) toast("Settings loaded: now drop in your photo"); else toast("Settings loaded");
    changed();
  } catch { toast("That isn't a settings file from this generator"); }
  input.value = "";
});
$("b-reset").addEventListener("click", () => { S = structuredClone(DEFAULTS); changed(); toast("Back to the default"); });

async function loadImage(file: File | undefined) {
  if (!file || !file.type.startsWith("image/")) { toast("Choose an image file"); return; }
  try {
    const bmp = await createImageBitmap(file);
    $("file-name").textContent = `${file.name} · ${bmp.width} × ${bmp.height}`;
    await client.setImage(bmp, `${file.name}:${file.size}:${file.lastModified}`);
    hasUpload = true;
    S.source = "upload";
    if (S.src.zoom < 1) { S.src.zoom = 1; S.src.fx = 0.5; S.src.fy = 0.5; }
    changed();
  } catch { toast("That image couldn't be read"); }
}
$<HTMLInputElement>("file").addEventListener("change", (e) => loadImage((e.target as HTMLInputElement).files?.[0]));
const drop = $("drop");
drop.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); $("file").click(); } });
for (const t of ["dragenter", "dragover"]) document.addEventListener(t, (e) => { e.preventDefault(); drop.classList.add("on"); });
for (const t of ["dragleave", "drop"]) document.addEventListener(t, (e) => { e.preventDefault(); drop.classList.remove("on"); });
document.addEventListener("drop", (e) => loadImage((e as DragEvent).dataTransfer?.files[0]));
document.addEventListener("paste", (e) => { const f = [...(e.clipboardData?.files ?? [])].find((x) => x.type.startsWith("image/")); if (f) loadImage(f); });

/* ---------- start ---------- */
buildUI();
changed();
document.fonts?.ready.then(() => render());
if ("serviceWorker" in navigator && import.meta.env.PROD) navigator.serviceWorker.register("./sw.js").catch(() => {});
