// Caches the app shell (the page, styles, scripts, map library, and
// icons) so a phone can open Truckers Map from the home screen even
// if the road has no signal. Recently viewed map tiles are kept too,
// so the last stretch of road stays on screen when the signal drops.
//
// After you edit the app, change CACHE below. Phones drop the old
// files and download the new ones on the next visit.

const CACHE = "truckers-map-shell-v50";
const TILE_CACHE = "truckers-map-tiles-v1";
const TILE_LIMIT = 900;

const SHELL = [
  "./",
  "./index.html",
  "./privacy.html",
  "./manifest.webmanifest",
  "./css/styles.css",
  "./js/config.js",
  "./js/categories.js",
  "./js/hazards.js",
  "./js/places.js",
  "./js/overpass.js",
  "./js/geocode.js",
  "./js/details.js",
  "./js/favorites.js",
  "./js/diesel.js",
  "./js/reports.js",
  "./js/scales.js",
  "./js/brands.js",
  "./js/sky.js",
  "./js/map-style.js",
  "./js/map.js",
  "./js/nav.js",
  "./js/routing.js",
  "./js/truck-profile.js",
  "./js/speedlimit.js",
  "./js/restrictions.js",
  "./js/traffic.js",
  "./js/truck-stops.js",
  "./data/us-truck-stops.json",
  "./data/liberty.json",
  "./js/nav-ui.js",
  "./js/app.js",
  "./vendor/leaflet/leaflet.css",
  "./vendor/leaflet/leaflet.js",
  "./vendor/maplibre/maplibre-gl.css",
  "./vendor/maplibre/maplibre-gl.js",
  "./vendor/leaflet/images/marker-icon.png",
  "./vendor/leaflet/images/marker-icon-2x.png",
  "./vendor/leaflet/images/marker-shadow.png",
  "./vendor/leaflet/images/layers.png",
  "./vendor/leaflet/images/layers-2x.png",
  "./icons/favicon-32.png",
  "./icons/icon-192.png",
  "./icons/icon-512.png",
  "./icons/icon-maskable-512.png",
];

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(SHELL)));
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((key) => key !== CACHE && key !== TILE_CACHE).map((key) => caches.delete(key)))
    )
  );
  self.clients.claim();
});

function isMapAsset(url) {
  return (
    url.hostname === "tiles.openfreemap.org" ||
    url.hostname.endsWith(".openfreemap.org") ||
    url.hostname === "server.arcgisonline.com" ||
    url.hostname === "tile.openstreetmap.org" ||
    url.hostname === "tiles.openfreemap.org"
  );
}

async function cacheMapAsset(request) {
  const cache = await caches.open(TILE_CACHE);
  const cached = await cache.match(request);
  try {
    const response = await fetch(request);
    if (response && response.ok) {
      await cache.put(request, response.clone());
      const keys = await cache.keys();
      if (keys.length > TILE_LIMIT) await cache.delete(keys[0]);
    }
    return response;
  } catch (error) {
    if (cached) return cached;
    throw error;
  }
}

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;

  const url = new URL(request.url);
  if (url.pathname.endsWith("/sw.js")) return;
  if (url.origin !== self.location.origin) {
    if (isMapAsset(url)) event.respondWith(cacheMapAsset(request));
    return;
  }

  if (request.mode === "navigate") {
    // Open the cached page immediately on the next launch, then
    // refresh it in the background.
    event.respondWith(
      caches.match("./index.html").then((cached) => {
        const update = fetch(request)
          .then((response) => {
            if (response && response.ok) {
              const copy = response.clone();
              caches.open(CACHE).then((cache) => cache.put("./index.html", copy));
            }
            return response;
          })
          .catch(() => cached);
        return cached || update;
      })
    );
    return;
  }

  event.respondWith(
    caches.match(request).then((cached) => {
      const update = fetch(request)
        .then((response) => {
          if (response && response.ok) {
            const copy = response.clone();
            caches.open(CACHE).then((cache) => cache.put(request, copy));
          }
          return response;
        })
        .catch(() => cached);
      return cached || update;
    })
  );
});
