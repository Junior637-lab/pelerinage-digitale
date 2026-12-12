const CACHE = "pop-digital-v2";
const ASSETS = [
  "./",
  "./index.html",
  "./manifest.json",
  "./css/style.css",
  "./assets/vierge.jpg",
  "./assets/eglise.jpg",
  "./assets/logo.png",
  "./js/erreurs.js",
  "./js/images.js",
  "./js/donnees.js",
  "./js/stockage.js",
  "./js/formulaires.js",
  "./js/inscription.js",
  "./js/badges.js",
  "./js/comptes.js",
  "./js/graphiques.js",
  "./js/pages-gestion.js",
  "./js/comptabilite.js",
  "./js/pages-documents.js",
  "./js/interface.js",
  "./js/echanges.js",
  "./js/pelerinages.js",
  "./js/periode.js",
  "./js/paiements.js",
  "./js/publication.js",
  "./js/supabase.js",
  "./js/acces.js",
  "./js/application.js",
  "./js/demarrage.js"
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
  if (u.pathname.includes("/rest/v1/")) return;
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
