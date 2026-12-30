// Nationwide truck stops saved with the app, so the map can show
// Love's, Pilot, Flying J, TA, and other real truck stops without
// waiting on a live Overpass download. The live query still fills
// in parking, scales, and rest areas for the current view.

import { isMajorBrand } from "./brands.js";
import { categoryFor } from "./categories.js";
import { dedupePlaces } from "./places.js";

let catalog = [];
let loadPromise = null;

export function truckStopCatalog() {
  return catalog;
}

export function placesFromTruckStopFile(payload) {
  const rows = Array.isArray(payload?.places) ? payload.places : [];
  const places = [];
  for (const row of rows) {
    if (!row?.tags || !Number.isFinite(row.lat) || !Number.isFinite(row.lon)) continue;
    if (categoryFor(row.tags) !== "truck_stop") continue;
    places.push({
      id: row.id || `stop/${row.lat},${row.lon}`,
      category: "truck_stop",
      kind: "place",
      lat: row.lat,
      lon: row.lon,
      geometry: null,
      tags: { ...row.tags },
    });
  }
  return dedupePlaces(places);
}

export async function loadUsTruckStops() {
  if (catalog.length) return catalog;
  if (!loadPromise) {
    loadPromise = fetch("./data/us-truck-stops.json")
      .then((response) => {
        if (!response.ok) throw new Error("Truck stop list failed to load.");
        return response.json();
      })
      .then((payload) => {
        catalog = placesFromTruckStopFile(payload);
        return catalog;
      })
      .catch((error) => {
        loadPromise = null;
        throw error;
      });
  }
  return loadPromise;
}

function isMajorStop(place) {
  if (isMajorBrand(place)) return true;
  const text = [place.tags.brand, place.tags.name, place.tags.operator].filter(Boolean).join(" ");
  return /travelcenters|sapp bros|roady|ambest|one9|casey/i.test(text);
}

export function truckStopsInBounds(bounds, zoom, places = catalog) {
  const hits = [];
  for (const place of places) {
    if (!bounds.contains([place.lat, place.lon])) continue;
    // Zoomed out, Hammer-style: show the major chain logos, not every
    // independent stop. Closer in, every saved truck stop can appear.
    if (zoom < 7 && !isMajorStop(place)) continue;
    hits.push(place);
  }
  if (hits.length <= 450) return hits;
  const major = hits.filter(isMajorStop);
  return major.length ? major.slice(0, 450) : hits.slice(0, 450);
}
