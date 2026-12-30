// Caches the app shell (the page, styles, scripts, map library, and
// icons) so a phone can open Truckers Map from the home screen even
// if the road has no signal. Live place data and map tiles are NOT
// cached: those change, and the tile servers ask apps not to store
// bulk copies.
//
// After you edit the app, change CACHE below. Phones drop the old
// files and download the new ones on the next visit.

const CACHE = "truckers-map-shell-v17";

const SHELL = [
  "./",
  "./index.html",
  "./manifest.webmanifest",
  "./css/styles.css",
  "./js/config.js",
  "./js/categories.js",
  "./js/hazards.js",
  "./js/places.js",
  "./js/overpass.js",
  "./js/geocode.js",
  "./js/details.js",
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
      Promise.all(keys.filter((key) => key !== CACHE).map((key) => caches.delete(key)))
    )
  );
  self.clients.claim();
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;

  const url = new URL(request.url);
  // Leave Overpass, Nominatim, and map tiles to the network.
  if (url.origin !== self.location.origin) return;
  if (url.pathname.endsWith("/sw.js")) return;

  if (request.mode === "navigate") {
    event.respondWith(fetch(request).catch(() => caches.match("./index.html")));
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
