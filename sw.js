const CACHE_NAME = 'olundar-pwa-v187';
const APP_SHELL_ASSETS = [
  "./",
  "./index.html",
  "./manifest.webmanifest",
  "./assets/icons/olundar-icon.svg",
  "./assets/sprites/olundar-sprite-sheet.svg",
  "./assets/sprites/unit-atlas.svg",
  "./assets/sprites/unit-atlas.png",
  "./assets/sprites/building-atlas.png",
  "./assets/sprites/prop-tree.png",
  "./assets/sprites/prop-peak.png",
  "./assets/sprites/terrain/plains.png",
  "./assets/sprites/terrain/forest.png",
  "./assets/sprites/terrain/hills.png",
  "./assets/sprites/terrain/mountains.png",
  "./assets/sprites/terrain/river.png",
  "./assets/sprites/terrain/marsh.png",
  "./assets/sprites/terrain/ruins.png",
  "./assets/sprites/terrain/blight.png",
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
