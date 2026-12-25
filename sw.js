const CACHE_NAME = 'olundar-pwa-v188';
// The painted atlases (about 5 MB) serve only the flat board, so they load when it is asked for.
const APP_SHELL_ASSETS = [
  "./",
  "./index.html",
  "./manifest.webmanifest",
  "./assets/icons/olundar-icon.svg",
  "./assets/sprites/olundar-sprite-sheet.svg",
  "./assets/sprites/unit-atlas.svg",
  "./data/meta.json",
  "./data/difficulty.json",
  "./data/scenarios.json",
  "./data/factions.json",
  "./data/terrain.json",
  "./data/units.json",
  "./data/buildings.json",
  "./data/resources.json",
  "./data/diplomacy.json",
  "./data/war-aims.json",
  "./data/crisis.json",
  "./data/map-lenses.json",
  "./data/objectives.json",
  "./data/cosmetics.json",
  "./data/edicts.json",
  "./data/warcraft.json",
  "./src/audio.js",
  "./src/content.js",
  "./src/cosmetics.js",
  "./src/engine/audio.js",
  "./src/engine/camera.js",
  "./src/engine/commands.js",
  "./src/engine/content-loader.js",
  "./src/engine/entity-factory.js",
  "./src/engine/particles.js",
  "./src/engine/pixi-renderer.js",
  "./src/main.js",
  "./src/map.js",
  "./src/mod-packs.js",
  "./src/pwa.js",
  "./src/render.js",
  "./src/rules.js",
  "./src/saveSlots.js",
  "./src/records.js",
  "./src/trials.js",
  "./src/laurels.js",
  "./src/orders.js",
  "./src/plan.js",
  "./src/saveTransfer.js",
  "./src/settings.js",
  "./src/style.css",
  "./src/play/main.js",
  "./src/play/board.js",
  "./src/play/panels.js",
  "./src/play/play.css",
  "./src/table/table.js",
  "./src/table/kit.js",
  "./src/table/ground.js",
  "./src/table/scenery.js",
  "./src/table/buildings.js",
  "./src/table/figures.js",
  "./src/table/overlay.js",
  "./src/table/portraits.js",
  "./vendor/three.min.js",
  "./vendor/fonts/marcellus.woff2",
  "./vendor/fonts/alegreya-sans-400.woff2",
  "./vendor/fonts/alegreya-sans-500.woff2",
  "./vendor/fonts/alegreya-sans-700.woff2",
  "./node_modules/pixi.js/dist/pixi.min.mjs"
];

const appShellUrls = APP_SHELL_ASSETS.map((asset) => new URL(asset, self.location).toString());

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then((cache) => cache.addAll(appShellUrls))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((key) => key !== CACHE_NAME).map((key) => caches.delete(key))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  const requestUrl = new URL(request.url);

  if (request.method !== 'GET' || requestUrl.origin !== self.location.origin) return;

  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request).catch(() => caches.match(new URL('./index.html', self.location).toString()))
    );
    return;
  }

  event.respondWith(
    caches.match(request).then((cached) => {
      if (cached) return cached;
      return fetch(request).then((response) => {
        if (response.ok && appShellUrls.includes(request.url)) {
          const copy = response.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(request, copy));
        }
        return response;
      });
    })
  );
});
