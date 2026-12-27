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
      kind: item.type || "",
      category: item.category || item.class || "",
      importance: Number(item.importance) || 0,
    }))
    .filter((item) => Number.isFinite(item.lat) && Number.isFinite(item.lon));
}

// Route planning auto-picks one match. Prefer a city or town when
// the driver typed a place name like "Dallas, TX", so a nearby
// school or shop does not become the start of the trip.
export function pickBestPlace(query, results) {
  if (!results.length) return null;
  const needle = String(query || "")
    .split(",")[0]
    .trim()
    .toLowerCase();
  const ranked = [...results].sort((a, b) => scorePlace(needle, b) - scorePlace(needle, a));
  return ranked[0];
}

function scorePlace(needle, result) {
  let score = result.importance || 0;
  const label = String(result.label || "").toLowerCase();
  if (needle && label.startsWith(needle)) score += 3;
  if (result.category === "place" || result.category === "boundary") score += 2;
  if (["city", "town", "village", "administrative", "municipality"].includes(result.kind)) {
    score += 2;
  }
  return score;
}
