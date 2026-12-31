// Download places for the current map view from the public
// Overpass API, with a short pause between requests and a memory
// cache so panning around the same highway doesn't ask again.

import {
  ALL_FUEL_ZOOM,
  CACHE_MS,
  HAZARD_MIN_ZOOM,
  HAZARD_MAX_SPAN,
  HEAVY_QUERY_BACKOFF_MS,
  MAX_SPAN,
  MAX_SPAN_FOR_ALL_FUEL,
  MIN_ZOOM,
  OVERPASS_ENDPOINTS,
  REQUEST_GAP_MS,
} from "./config.js";
import { filtersForZoom } from "./categories.js";
import { dedupeClearances } from "./hazards.js";
import { dedupePlaces, elementToHazards, elementToPlace } from "./places.js";

const coverage = [];
const hazardCoverage = [];
let lastRequestAt = 0;
let heavyUnavailableUntil = 0;

export function areaIsTooWide(zoom, bbox) {
  if (zoom < MIN_ZOOM) return true;
  return spanTooBig(bbox, MAX_SPAN);
}

export function hazardAreaIsTooWide(zoom, bbox) {
  if (zoom < HAZARD_MIN_ZOOM) return true;
  return spanTooBig(bbox, HAZARD_MAX_SPAN);
}

// "all" includes every fuel station. "trucks" is truck stops,
// diesel-tagged fuel, and the other truck POIs — a lighter query.
export function queryMode() {
  return "trucks";
}

function spanTooBig(bbox, limit) {
  return bbox.north - bbox.south > limit || bbox.east - bbox.west > limit;
}

export function filtersForMode(mode) {
  return filtersForZoom(mode === "all" ? ALL_FUEL_ZOOM : MIN_ZOOM, { hazards: false });
}

export function hazardFiltersForZoom(zoom) {
  return filtersForZoom(zoom, { hazards: true });
}

export function buildWeighQuery(bbox) {
  const box = `(${num(bbox.south)},${num(bbox.west)},${num(bbox.north)},${num(bbox.east)})`;
  return `/* Truckers Map scales */\n[out:json][timeout:25];\n(\n  nwr["amenity"="weighbridge"]${box};\n  nwr["highway"="weigh_station"]${box};\n  nwr["enforcement"="weight"]${box};\n);\nout center tags;`;
}

export function buildQuery(bbox, mode) {
  const box = `(${num(bbox.south)},${num(bbox.west)},${num(bbox.north)},${num(bbox.east)})`;
  const lines = filtersForMode(mode).map((filter) => `  ${filter}${box};`);
  return `/* Truckers Map */\n[out:json][timeout:25];\n(\n${lines.join("\n")}\n);\nout center tags;`;
}

export function buildHazardQuery(bbox, zoom) {
  const box = `(${num(bbox.south)},${num(bbox.west)},${num(bbox.north)},${num(bbox.east)})`;
  const lines = hazardFiltersForZoom(zoom).map((filter) => `  ${filter}${box};`);
  // Exit numbers are not a toggle. They ride along with the hazard
  // download so a zoomed-in interstate still shows Exit 418A badges.
  if (zoom >= 13) lines.push(`  node["highway"="motorway_junction"]${box};`);
  return `/* Truckers Map hazards */\n[out:json][timeout:25];\n(\n${lines.join("\n")}\n);\nout geom tags;`;
}

export function expandBbox(bbox, fraction) {
  const latPad = (bbox.north - bbox.south) * fraction;
  const lonPad = (bbox.east - bbox.west) * fraction;
  return {
    south: bbox.south - latPad,
    west: bbox.west - lonPad,
    north: bbox.north + latPad,
    east: bbox.east + lonPad,
  };
}

export function placesFromPayload(payload) {
  const elements = payload && payload.elements ? payload.elements : [];
  return dedupePlaces(elements.map(elementToPlace).filter(Boolean));
}

export function hazardsFromPayload(payload) {
  const elements = payload && payload.elements ? payload.elements : [];
  const hazards = [];
  const exits = [];
  for (const element of elements) {
    if (element.tags?.highway === "motorway_junction") {
      const lat = element.lat ?? element.center?.lat;
      const lon = element.lon ?? element.center?.lon;
      if (Number.isFinite(lat) && Number.isFinite(lon) && element.tags.ref) {
        exits.push({
          id: `${element.type}/${element.id}/exit`,
          category: "exit",
          kind: "exit",
          lat,
          lon,
          tags: { ...element.tags },
        });
      }
      continue;
    }
    hazards.push(...elementToHazards(element));
  }
  return { hazards: dedupeClearances(hazards), exits };
}

function num(value) {
  return Number(value).toFixed(5);
}

function covers(outer, inner) {
  return (
    outer.south <= inner.south + 1e-6 &&
    outer.west <= inner.west + 1e-6 &&
    outer.north >= inner.north - 1e-6 &&
    outer.east >= inner.east - 1e-6
  );
}

function findCoverage(list, bbox, mode) {
  const now = Date.now();
  return list.find((entry) => {
    if (now - entry.at > CACHE_MS) return false;
    if (mode === "all" && entry.mode !== "all") return false;
    if (mode != null && entry.zoom != null && entry.zoom < mode) return false;
    return covers(entry.bbox, bbox);
  });
}

function remember(list, entry) {
  list.push({ ...entry, at: Date.now() });
  if (list.length > 40) list.shift();
}

function sleep(ms, signal) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      const error = new Error("Aborted");
      error.name = "AbortError";
      reject(error);
    };
    if (signal?.aborted) {
      onAbort();
      return;
    }
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

async function pauseForCourtesy(signal) {
  const wait = REQUEST_GAP_MS - (Date.now() - lastRequestAt);
  if (wait > 0) await sleep(wait, signal);
  lastRequestAt = Date.now();
}

async function postQuery(endpoint, query, signal) {
  const timeout = AbortSignal.timeout(40000);
  const combined = signal ? AbortSignal.any([signal, timeout]) : timeout;
  const response = await fetch(endpoint, {
    method: "POST",
    headers: {
      Accept: "application/json",
      "Content-Type": "application/x-www-form-urlencoded;charset=UTF-8",
    },
    body: new URLSearchParams({ data: query }),
    signal: combined,
  });
  if (!response.ok) {
    const error = new Error(`Map data server replied ${response.status}`);
    error.status = response.status;
    throw error;
  }
  const text = await response.text();
  let payload;
  try {
    payload = JSON.parse(text);
  } catch {
    const error = new Error("The map data server sent a page instead of place data.");
    error.status = 502;
    throw error;
  }
  if (!payload.elements) {
    const error = new Error(payload.remark || "The map data server sent an unexpected response.");
    error.status = 502;
    throw error;
  }
  return payload;
}

async function downloadPayload(query, signal) {
  await pauseForCourtesy(signal);
  let lastError = null;
  for (const endpoint of OVERPASS_ENDPOINTS) {
    for (let attempt = 0; attempt < 2; attempt += 1) {
      try {
        return await postQuery(endpoint, query, signal);
      } catch (error) {
        if (error.name === "AbortError") throw error;
        lastError = error;
        const retryable = [429, 502, 503, 504].includes(error.status);
        if (!retryable || attempt === 1) break;
        await sleep(2000, signal);
      }
    }
  }
  throw lastError || new Error("Could not reach the map data server.");
}

async function download(bbox, mode, signal) {
  const payload = await downloadPayload(buildQuery(bbox, mode), signal);
  return placesFromPayload(payload);
}

// Returns the places for this view. `reduced` means the full fuel
// query was skipped or failed and only the lighter query ran.
export async function loadWeighStations(bbox, { signal } = {}) {
  const payload = await downloadPayload(buildWeighQuery(expandBbox(bbox, 0.15)), signal);
  return placesFromPayload(payload).filter((place) => place.category === "weigh_station");
}

export async function loadPlaces(bbox, mode, { signal } = {}) {
  const cached = findCoverage(coverage, bbox, mode);
  if (cached) {
    return { places: cached.places, fromCache: true, mode: cached.mode, reduced: false };
  }

  const queryBbox = expandBbox(bbox, 0.25);
  const heavyBlocked = mode === "all" && Date.now() < heavyUnavailableUntil;
  if (heavyBlocked) {
    const lighter = findCoverage(coverage, bbox, "trucks");
    if (lighter) {
      return { places: lighter.places, fromCache: true, mode: "trucks", reduced: true };
    }
  }
  const modeToRun = heavyBlocked ? "trucks" : mode;

  try {
    const places = await download(queryBbox, modeToRun, signal);
    remember(coverage, { bbox: queryBbox, mode: modeToRun, places });
    return {
      places,
      fromCache: false,
      mode: modeToRun,
      reduced: modeToRun !== mode,
    };
  } catch (error) {
    if (error.name === "AbortError" || modeToRun !== "all") throw error;
    heavyUnavailableUntil = Date.now() + HEAVY_QUERY_BACKOFF_MS;
    const places = await download(queryBbox, "trucks", signal);
    remember(coverage, { bbox: queryBbox, mode: "trucks", places });
    return { places, fromCache: false, mode: "trucks", reduced: true };
  }
}

export async function loadHazards(bbox, zoom, { signal } = {}) {
  if (hazardAreaIsTooWide(zoom, bbox)) {
    return { hazards: [], exits: [], fromCache: false };
  }
  const cached = hazardCoverage.find((entry) => {
    if (Date.now() - entry.at > CACHE_MS) return false;
    if (entry.zoom < zoom && zoom >= 14 && entry.zoom < 14) return false;
    return covers(entry.bbox, bbox);
  });
  if (cached) {
    return { hazards: cached.hazards, exits: cached.exits, fromCache: true };
  }
  const queryBbox = expandBbox(bbox, 0.2);
  const payload = await downloadPayload(buildHazardQuery(queryBbox, zoom), signal);
  const parsed = hazardsFromPayload(payload);
  remember(hazardCoverage, { bbox: queryBbox, zoom, ...parsed });
  return { ...parsed, fromCache: false };
}
