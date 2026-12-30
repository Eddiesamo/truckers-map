// After a route is drawn, check OpenStreetMap for posted limits
// that conflict with the saved truck profile. Valhalla already
// tries to avoid these. This is a second look, not a substitute
// for road signs.

import { OVERPASS_ENDPOINTS, REQUEST_GAP_MS } from "./config.js";
import { parseMaxheight, parseMaxweightTons } from "./hazards.js";
import { nearestOnRoute } from "./nav.js";
import { profileToMetric } from "./truck-profile.js";

export function restrictionConflicts(tags, profile) {
  if (!tags) return [];
  const truck = profileToMetric(profile);
  const conflicts = [];
  const height = parseMaxheight(tags.maxheight);
  if (height && truck.heightM > height.meters + 0.05) {
    conflicts.push(`Height ${tags.maxheight} is below this truck`);
  }
  const weight = parseMaxweightTons(tags.maxweight);
  if (weight != null && truck.weightTons > weight + 0.2) {
    conflicts.push(`Weight limit ${tags.maxweight} is below this truck`);
  }
  const width = parseMaxheight(tags.maxwidth);
  if (width && truck.widthM > width.meters + 0.05) {
    conflicts.push(`Width limit ${tags.maxwidth} is below this truck`);
  }
  const length = parseMaxheight(tags.maxlength);
  if (length && truck.lengthM > length.meters + 0.2) {
    conflicts.push(`Length limit ${tags.maxlength} is below this truck`);
  }
  if (tags.hgv === "no") conflicts.push("Trucks not allowed");
  if (truck.hazmat && (tags.hazmat === "no" || tags["hazmat:conditional"])) {
    conflicts.push("Hazardous materials restricted");
  }
  return conflicts;
}

export function conflictsFromElements(elements, profile) {
  const found = [];
  for (const element of elements || []) {
    const reasons = restrictionConflicts(element.tags, profile);
    if (!reasons.length) continue;
    found.push({
      id: `${element.type}/${element.id}`,
      name: element.tags?.name || element.tags?.ref || "Road on this route",
      reasons,
      tags: element.tags,
    });
  }
  return found;
}

function padBox(box, pad) {
  return {
    south: box.south - pad,
    west: box.west - pad,
    north: box.north + pad,
    east: box.east + pad,
  };
}

// Cover the whole drawn route, including long trips across states.
// Each box stays small enough for the free Overpass server.
export function routeCheckBoxes(coordinates, maxSpan = 0.9, pad = 0.03) {
  const boxes = [];
  let current = null;
  for (const point of coordinates || []) {
    if (!Number.isFinite(point?.lat) || !Number.isFinite(point?.lon)) continue;
    if (!current) {
      current = { south: point.lat, north: point.lat, west: point.lon, east: point.lon };
      continue;
    }
    const next = {
      south: Math.min(current.south, point.lat),
      north: Math.max(current.north, point.lat),
      west: Math.min(current.west, point.lon),
      east: Math.max(current.east, point.lon),
    };
    if (next.north - next.south > maxSpan || next.east - next.west > maxSpan) {
      boxes.push(padBox(current, pad));
      current = { south: point.lat, north: point.lat, west: point.lon, east: point.lon };
    } else {
      current = next;
    }
  }
  if (current) boxes.push(padBox(current, pad));
  return boxes;
}

function wayNearRoute(element, coordinates, maxMeters = 45) {
  const geometry = element.geometry || [];
  const samples = geometry.length
    ? geometry
    : Number.isFinite(element.center?.lat)
      ? [element.center]
      : [];
  for (const sample of samples) {
    const hit = nearestOnRoute(sample, coordinates);
    if (hit && hit.distanceMeters <= maxMeters) return true;
  }
  return false;
}

const LOCAL_ROADS = new Set(["residential", "service", "living_street", "unclassified"]);

export function conflictsNearRoute(elements, coordinates, profile) {
  const near = (elements || []).filter((element) => {
    const local = LOCAL_ROADS.has(element.tags?.highway);
    return wayNearRoute(element, coordinates, local ? 18 : 40);
  });
  const found = conflictsFromElements(near, profile);
  const unique = [];
  const seen = new Set();
  for (const item of found) {
    const key = `${item.name}|${item.reasons.join(",")}`;
    if (seen.has(key)) continue;
    seen.add(key);
    unique.push(item);
  }
  return unique;
}

async function queryBox(box, signal) {
  const bounds = `(${box.south.toFixed(4)},${box.west.toFixed(4)},${box.north.toFixed(4)},${box.east.toFixed(4)})`;
  const query = `/* Truckers Map route limits */\n[out:json][timeout:25];\n(\n  way["highway"]["maxheight"]${bounds};\n  way["highway"]["maxweight"]${bounds};\n  way["highway"]["maxwidth"]${bounds};\n  way["highway"]["hgv"="no"]${bounds};\n  way["highway"]["hazmat"="no"]${bounds};\n);\nout tags geom;`;
  for (const endpoint of OVERPASS_ENDPOINTS) {
    try {
      const response = await fetch(endpoint, {
        method: "POST",
        headers: {
          Accept: "application/json",
          "Content-Type": "application/x-www-form-urlencoded;charset=UTF-8",
        },
        body: new URLSearchParams({ data: query }),
        signal,
      });
      if (!response.ok) continue;
      const payload = await response.json().catch(() => null);
      if (!payload || payload.remark || !Array.isArray(payload.elements)) continue;
      return payload.elements;
    } catch (error) {
      if (error.name === "AbortError") throw error;
    }
  }
  return null;
}

export async function checkRouteRestrictions(route, profile, { signal } = {}) {
  const coordinates = route?.coordinates || [];
  const boxes = routeCheckBoxes(coordinates);
  if (!boxes.length) return [];
  const elements = [];
  let answered = 0;
  for (const box of boxes) {
    await sleep(REQUEST_GAP_MS, signal);
    const found = await queryBox(box, signal);
    if (!found) continue;
    answered += 1;
    elements.push(...found);
  }
  if (!answered) {
    const error = new Error("Could not check bridges and weight limits on this route.");
    throw error;
  }
  return conflictsNearRoute(elements, coordinates, profile);
}

function sleep(ms, signal) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(resolve, ms);
    signal?.addEventListener(
      "abort",
      () => {
        clearTimeout(timer);
        const error = new Error("Aborted");
        error.name = "AbortError";
        reject(error);
      },
      { once: true }
    );
  });
}
