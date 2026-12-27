// Only cache the application shell. CalDAV and credentials never enter Cache Storage.
const prefix = "tasks-shell:" + self.registration.scope + ":";
const cacheName = prefix + BUILD_ID;
const files = FILES.map((path) => new URL(path, self.registration.scope).href);
self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(cacheName).then((cache) => cache.addAll(files)));
});
self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      for (const key of await caches.keys())
        if (key.startsWith(prefix) && key !== cacheName)
          await caches.delete(key);
      await self.clients.claim();
    })(),
  );
});
self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET" || req.headers.has("Authorization")) return;
  const target = req.url === self.registration.scope ? files[0] : req.url;
  if (!files.includes(target)) return;
  event.respondWith(
    caches
      .open(cacheName)
      .then(async (cache) => (await cache.match(target)) || fetch(req)),
  );
});
