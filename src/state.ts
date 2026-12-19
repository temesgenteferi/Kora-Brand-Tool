import { brand, type Settings } from "./types";

// Settings travel in the address as #s=<base64url JSON>, so a link reopens the same asset.
const enc = (s: Settings) => btoa(String.fromCharCode(...new TextEncoder().encode(JSON.stringify(s)))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const dec = (t: string): unknown => {
  const b = atob(t.replace(/-/g, "+").replace(/_/g, "/"));
  return JSON.parse(new TextDecoder().decode(Uint8Array.from(b, (c) => c.charCodeAt(0))));
};

export const writeLink = (s: Settings) => "#s=" + enc(s);
export function readLink(): unknown | null {
  const m = location.hash.match(/^#s=([\w-]+)$/);
  if (!m) return null;
  try { return dec(m[1]); } catch { return null; }
}
export function saveLocal(s: Settings) { try { localStorage.setItem(brand.storageKey, JSON.stringify(s)); } catch { /* private mode */ } }
export function loadLocal(): unknown | null {
  try { return JSON.parse(localStorage.getItem(brand.storageKey) ?? "null"); } catch { return null; }
}
