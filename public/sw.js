// Network first, cache as a fallback: always fresh when online, still opens offline after one visit.
const CACHE = "kora-asset-generator-v1";
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));
self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== "GET" || url.origin !== location.origin) return;
  e.respondWith(
    caches.open(CACHE).then(async (cache) => {
      try {
        const res = await fetch(e.request);
        if (res.ok) cache.put(e.request, res.clone());
        return res;
      } catch {
        const hit = await cache.match(e.request, { ignoreSearch: true });
        if (hit) return hit;
        throw new Error("Offline and not cached");
      }
    }),
  );
});
