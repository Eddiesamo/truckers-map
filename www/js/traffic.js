// Construction and slow-traffic checks for the route ahead.
// Construction comes from OpenStreetMap. Live jam speeds are not on
// a free keyless feed, so slow traffic is read from the truck's own
// speed while navigating. Both delays are added to the ETA.

import { OVERPASS_ENDPOINTS, REQUEST_GAP_MS } from "./config.js";
import { nearestOnRoute, pointAtDistance } from "./nav.js";
import { metersBetween } from "./places.js";

const CONSTRUCTION_SPEED_MPS = 11.2;
// Keep a construction way only when it sits on the driven road.
// A parallel frontage road is usually farther away than this.
const MATCH_METERS = 18;
const DRIVABLE = /motorway|trunk|primary|secondary|tertiary|unclassified|residential|living_street|road|motorway_link|trunk_link|primary_link|secondary_link|tertiary_link/;

export function isConstructionTags(tags = {}) {
  if (tags.highway === "construction") {
    const kind = tags.construction || tags["construction:highway"] || "";
    return !kind || DRIVABLE.test(kind);
  }
  if (tags.construction && tags.construction !== "no" && DRIVABLE.test(tags.highway || "")) return true;
  if (tags["construction:highway"] && DRIVABLE.test(tags["construction:highway"])) return true;
  return false;
}

export function routeSlice(coordinates, fromMeters, toMeters) {
  const start = Math.max(0, Number(fromMeters) || 0);
  const end = Math.max(start, Number(toMeters) || 0);
  const points = [];
  for (let meters = start; meters < end; meters += 20) {
    const point = pointAtDistance(coordinates, meters);
    if (point) points.push({ lat: point.lat, lon: point.lon });
  }
  const last = pointAtDistance(coordinates, end);
  if (last) points.push({ lat: last.lat, lon: last.lon });
  return points;
}

export function constructionFromElements(elements) {
  const zones = [];
  for (const element of elements || []) {
    if (!isConstructionTags(element.tags)) continue;
    const geometry = element.geometry || [];
    const point = geometry.length
      ? geometry[Math.floor(geometry.length / 2)]
      : Number.isFinite(element.lat)
        ? { lat: element.lat, lon: element.lon }
        : null;
    if (!point) continue;
    let lengthMeters = 0;
    for (let i = 1; i < geometry.length; i += 1) {
      lengthMeters += metersBetween(geometry[i - 1], geometry[i]);
    }
    zones.push({
      id: `${element.type}/${element.id}`,
      name: element.tags?.name || element.tags?.ref || "Construction",
      lat: point.lat,
      lon: point.lon,
      lengthMeters: Math.max(180, lengthMeters || 350),
      geometry,
    });
  }
  return zones;
}

export function streetOnRoute(zoneName, streets) {
  const name = String(zoneName || "").trim().toLowerCase();
  if (!name || name === "construction") return false;
  return (streets || []).some((street) => {
    const label = String(street || "").trim().toLowerCase();
    return label && (label.includes(name) || name.includes(label));
  });
}

export function zonesOnRoute(zones, coordinates, streets = []) {
  if (!coordinates?.length) return [];
  const matched = [];
  for (const zone of zones || []) {
    const samples = zone.geometry?.length ? zone.geometry : [zone];
    let nearest = null;
    for (const sample of samples) {
      const hit = nearestOnRoute(sample, coordinates);
      if (!hit) continue;
      if (!nearest || hit.distanceMeters < nearest.distanceMeters) nearest = hit;
    }
    if (!nearest) continue;
    const onRoad = nearest.distanceMeters <= MATCH_METERS;
    const sameStreet = nearest.distanceMeters <= 48 && streetOnRoute(zone.name, streets);
    if (!onRoad && !sameStreet) continue;
    const along = nearestOnRoute(zone, coordinates) || nearest;
    const half = Math.max(90, (zone.lengthMeters || 350) / 2);
    matched.push({
      ...zone,
      progressMeters: along.progressMeters,
      offRouteMeters: nearest.distanceMeters,
      geometry: routeSlice(coordinates, along.progressMeters - half, along.progressMeters + half),
    });
  }
  matched.sort((a, b) => a.progressMeters - b.progressMeters);
  return mergeNearbyZones(matched, coordinates);
}

export function mergeNearbyZones(zones, coordinates, gapMeters = 160) {
  const merged = [];
  for (const zone of zones || []) {
    const last = merged[merged.length - 1];
    if (last && zone.progressMeters - last.progressMeters < gapMeters) {
      last.lengthMeters += Math.max(80, zone.lengthMeters || 180);
      if ((!last.name || last.name === "Construction") && zone.name && zone.name !== "Construction") {
        last.name = zone.name;
      }
      const half = Math.max(90, last.lengthMeters / 2);
      last.geometry = routeSlice(coordinates, last.progressMeters - 40, last.progressMeters + half);
      continue;
    }
    merged.push({ ...zone });
  }
  return merged;
}

export function constructionDelaySeconds(zones, routeSpeedMps) {
  const cruise = Math.max(8, Number(routeSpeedMps) || 22);
  let delay = 0;
  for (const zone of zones || []) {
    const length = Math.max(180, Number(zone.lengthMeters) || 350);
    const normal = length / cruise;
    const slow = length / CONSTRUCTION_SPEED_MPS;
    delay += Math.max(45, slow - normal);
  }
  return delay;
}

export function nextZoneAhead(zones, progressMeters) {
  const ahead = (zones || []).filter((zone) => zone.progressMeters >= (Number(progressMeters) || 0) - 40);
  return ahead[0] || null;
}

export function trafficDelaySeconds(remainingMeters, remainingSeconds, speedMps, slowHits) {
  if ((Number(slowHits) || 0) < 4) return 0;
  const liveSpeed = Number.isFinite(speedMps) && speedMps >= 2.2 ? speedMps : 3.6;
  const liveSeconds = Math.max(0, Number(remainingMeters) || 0) / liveSpeed;
  return Math.max(0, liveSeconds - Math.max(0, Number(remainingSeconds) || 0));
}

export function isSlowTraffic(speedMps, expectedMps) {
  if (!Number.isFinite(speedMps) || !Number.isFinite(expectedMps) || expectedMps < 6) return false;
  return speedMps < expectedMps * 0.55;
}

function sampleRoute(coordinates, maxPoints = 28) {
  if (!coordinates?.length) return [];
  if (coordinates.length <= maxPoints) return coordinates;
  const step = (coordinates.length - 1) / (maxPoints - 1);
  const points = [];
  for (let i = 0; i < maxPoints; i += 1) points.push(coordinates[Math.round(i * step)]);
  return points;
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

export async function loadRouteConstruction(route, { signal } = {}) {
  const points = sampleRoute(route?.coordinates || []);
  if (points.length < 2) return [];
  const line = points.map((point) => `${point.lat.toFixed(5)},${point.lon.toFixed(5)}`).join(",");
  const query = `/* Truckers Map construction */\n[out:json][timeout:25];\n(\n  way(around:45,${line})["highway"="construction"];\n  way(around:45,${line})["construction"]["highway"];\n);\nout tags geom;`;
  await sleep(REQUEST_GAP_MS, signal);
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
      if (!payload || !Array.isArray(payload.elements)) continue;
      const streets = (route.steps || []).map((step) => step.street || step.name || "");
      return zonesOnRoute(constructionFromElements(payload.elements), route.coordinates, streets);
    } catch (error) {
      if (error.name === "AbortError") throw error;
    }
  }
  return [];
}
