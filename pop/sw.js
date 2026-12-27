const CACHE = "pelerinages-digital-react-v11";
const ASSETS = [
  "./manifest.json",
  "./css/style.css",
  "./assets/vierge.jpg",
  "./assets/eglise.jpg",
  "./assets/logo.png",
];

self.addEventListener("install", e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(ASSETS)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", e => {
  e.waitUntil(
    caches.keys().then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", e => {
  if (e.request.method !== "GET") return;
  const u = new URL(e.request.url);
  // Ne jamais mettre en cache les requêtes externes ou API/Auth Supabase
  if (u.origin !== self.location.origin) return;
  if (
    u.pathname.includes("/rest/v1/")
    || u.pathname.includes("/auth/v1/")
    || u.pathname.includes("/functions/v1/")
  ) {
    return;
  }

  // Network-first pour les pages HTML (navigation) afin d'éviter de charger une ancienne version après un déploiement
  const isNavigation =
    e.request.mode === "navigate"
    || u.pathname === "/"
    || u.pathname.endsWith("/index.html");

  if (isNavigation) {
    e.respondWith(
      fetch(e.request)
        .then(res => {
          if (res && res.ok) {
            const copy = res.clone();
            caches.open(CACHE).then(c => c.put(e.request, copy)).catch(() => {});
          }
          return res;
        })
        .catch(() => caches.match(e.request).then(cached => cached || caches.match("/index.html")))
    );
    return;
  }

  // Stale-while-revalidate pour les ressources statiques
  e.respondWith(
    caches.match(e.request).then(cached => {
      const net = fetch(e.request).then(res => {
        if (res && res.ok) {
          const copy = res.clone();
          caches.open(CACHE).then(c => c.put(e.request, copy)).catch(() => {});
        }
        return res;
      }).catch(() => cached);
      return cached || net;
    })
  );
});
