// City and address search via Nominatim, the free OpenStreetMap geocoder.
//
// Nominatim's usage policy asks for at most about one request per
// second, a real identifying page (the browser sends Referer for us),
// and no autocomplete-on-every-keystroke. This app searches only when
// the driver presses Search. The browser will not let a page set its
// own User-Agent; that is expected.

import { NOMINATIM_URL, REQUEST_GAP_MS } from "./config.js";

let lastRequestAt = 0;

function sleep(ms) {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

export async function searchPlaces(query, bbox) {
  const text = query.trim();
  if (!text) return [];

  const wait = REQUEST_GAP_MS - (Date.now() - lastRequestAt);
  if (wait > 0) await sleep(wait);
  lastRequestAt = Date.now();

  const url = new URL(NOMINATIM_URL);
  url.searchParams.set("q", text);
  url.searchParams.set("format", "jsonv2");
  url.searchParams.set("limit", "5");
  url.searchParams.set("addressdetails", "1");
  // Bias results toward the map the driver is already looking at,
  // without hiding matches in other states.
  if (bbox) {
    url.searchParams.set("viewbox", `${bbox.west},${bbox.north},${bbox.east},${bbox.south}`);
  }

  const response = await fetch(url, {
    headers: { Accept: "application/json" },
  });
  if (response.status === 429) {
    throw new Error("Search is busy. Wait a moment and try again.");
  }
  if (!response.ok) {
    throw new Error("Search failed. Try again in a moment.");
  }
  const results = await response.json();
  if (!Array.isArray(results)) return [];
  return results
    .map((item) => ({
      label: item.display_name || "Unnamed result",
      lat: Number(item.lat),
      lon: Number(item.lon),
    }))
    .filter((item) => Number.isFinite(item.lat) && Number.isFinite(item.lon));
}
