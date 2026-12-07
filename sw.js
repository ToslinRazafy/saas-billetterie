/* ==========================================================================
   Service worker — Billetterie QR
   Objectif : garder l'application utilisable sur le terrain, même avec un
   réseau instable. Les données restent dans le localStorage du navigateur.
   ========================================================================== */

const VERSION = "billetterie-qr-v1";

/** Pages et ressources indispensables au premier chargement hors-ligne. */
const SHELL = [
  "./",
  "./index.html",
  "./404.html",
  "./robots.txt",
  "./sitemap.xml",
  "./manifest.json",
  "./admin/",
  "./admin/manifest.json",
  "./scanner/",
  "./scanner/manifest.json",
  "./super/",
  "./inscription/",
  "./billet/",
  "./profil/",
  "./faq/",
  "./confidentialite/",
  "./mentions-legales/",
  "./css/auth.css",
  "./css/content.css",
  "./css/footer.css",
  "./js/backend.js",
  "./js/localdb.js",
  "./js/api.js",
  "./js/logic.js",
  "./js/plans.js",
  "./js/seed.js",
  "./js/auth-visual.js",
  "./js/backup.js",
  "./js/pwa.js",
  "./data/seed.json",
  "./data/plans.json",
  "./icons/icon-192.png",
  "./icons/icon-512.png",
];

/** Bibliothèques et polices chargées depuis des CDN. */
const CDN_PATTERNS = [
  /html5-qrcode/i,
  /qrcodejs/i,
  /jspdf/i,
  /fonts\.googleapis\.com/i,
  /fonts\.gstatic\.com/i,
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(VERSION);
      // On ajoute chaque ressource séparément : une page manquante ne doit pas
      // faire échouer toute l'installation du service worker.
      await Promise.all(
        SHELL.map(async (url) => {
          try {
            await cache.add(new Request(url, { cache: "reload" }));
          } catch {
            /* ressource absente ou réseau indisponible : on réessaiera plus tard */
          }
        }),
      );
      await self.skipWaiting();
    })(),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      await Promise.all(keys.filter((key) => key !== VERSION).map((key) => caches.delete(key)));
      await self.clients.claim();
    })(),
  );
});

self.addEventListener("message", (event) => {
  if (event.data === "SKIP_WAITING") self.skipWaiting();
});

function isCacheable(request) {
  if (request.method !== "GET") return false;
  let url;
  try {
    url = new URL(request.url);
  } catch {
    return false;
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") return false;
  return url.origin === self.location.origin || CDN_PATTERNS.some((pattern) => pattern.test(url.href));
}

function offlineFallback() {
  const home = self.registration.scope;
  const html = `<!doctype html>
<html lang="fr">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Hors-ligne — Billetterie QR</title>
  <style>
    :root { color-scheme: light; }
    * { box-sizing: border-box; }
    body { margin: 0; min-height: 100svh; display: grid; place-items: center; padding: 24px; background: #f6f8fb; color: #0f172a; font: 400 1rem/1.6 Hind, system-ui, -apple-system, "Segoe UI", sans-serif; }
    main { width: min(560px, 100%); padding: 32px; border: 1px solid #e2e8f0; border-radius: 22px; background: #fff; box-shadow: 0 30px 70px -48px rgba(15, 23, 42, .55); }
    .dot { display: inline-flex; align-items: center; gap: 8px; padding: 5px 11px; border-radius: 999px; background: #fef3c7; color: #92400e; font-size: .8rem; font-weight: 700; }
    .dot::before { content: ""; width: 7px; height: 7px; border-radius: 50%; background: #f59e0b; }
    h1 { margin: 18px 0 10px; font: 800 clamp(1.8rem, 6vw, 2.5rem)/1.05 "Bricolage Grotesque", "Arial Narrow", system-ui, sans-serif; letter-spacing: -.03em; }
    p { margin: 0; color: #475569; }
    ul { margin: 18px 0 0; padding-left: 20px; color: #475569; display: grid; gap: 7px; }
    .actions { display: flex; flex-wrap: wrap; gap: 10px; margin-top: 24px; }
    a, button { display: inline-flex; align-items: center; justify-content: center; min-height: 46px; padding: 0 18px; border-radius: 11px; border: 1px solid #cbd5e1; background: #fff; color: #0f172a; font: 600 .95rem Hind, system-ui, sans-serif; text-decoration: none; cursor: pointer; }
    a.primary { border-color: #1d4ed8; background: #1d4ed8; color: #fff; }
    small { display: block; margin-top: 18px; color: #64748b; }
  </style>
</head>
<body>
  <main>
    <span class="dot">Mode hors-ligne</span>
    <h1>Le réseau est indisponible.</h1>
    <p>Billetterie QR continue de fonctionner avec les données déjà enregistrées dans ce navigateur.</p>
    <ul>
      <li>Les billets et les validations restent locaux.</li>
      <li>Le scanner peut continuer à vérifier les billets déjà chargés.</li>
      <li>Reconnectez-vous dès que possible pour synchroniser les autres onglets.</li>
    </ul>
    <div class="actions">
      <button class="primary" type="button" onclick="location.reload()">Réessayer</button>
      <a href="${home}">Retour à l'accueil</a>
    </div>
    <small>Astuce : installez l'application depuis le menu du navigateur pour un accès plein écran.</small>
  </main>
</body>
</html>`;
  return new Response(html, {
    status: 200,
    headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" },
  });
}

async function networkFirst(request) {
  const cache = await caches.open(VERSION);
  try {
    const fresh = await fetch(request);
    if (fresh && (fresh.ok || fresh.type === "opaque")) cache.put(request, fresh.clone());
    return fresh;
  } catch {
    const cached = await cache.match(request);
    if (cached) return cached;
    if (request.mode === "navigate") return offlineFallback();
    throw new Error("Réseau indisponible");
  }
}

async function staleWhileRevalidate(request, event) {
  const cache = await caches.open(VERSION);
  const cached = await cache.match(request);
  // On rafraîchit toujours la copie en arrière-plan : les mises à jour du site
  // sont prises en compte au chargement suivant, sans bloquer le mode hors-ligne.
  const network = fetch(request)
    .then((fresh) => {
      if (fresh && (fresh.ok || fresh.type === "opaque")) cache.put(request, fresh.clone());
      return fresh;
    })
    .catch(() => null);

  if (cached) {
    event.waitUntil(network);
    return cached;
  }

  const fresh = await network;
  if (fresh) return fresh;
  throw new Error("Réseau indisponible");
}

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (!isCacheable(request)) return;

  // Les navigations sont prioritaires au réseau pour récupérer les mises à jour,
  // puis basculent sur le cache (ou la page hors-ligne) si le réseau échoue.
  if (request.mode === "navigate") {
    event.respondWith(networkFirst(request));
    return;
  }

  event.respondWith(staleWhileRevalidate(request, event));
});
