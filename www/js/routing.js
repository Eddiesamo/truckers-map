// Isolated routing layer. Today this talks to the public OSRM
// server named in config.js. The rest of the app only uses the
// route object returned here:
//
//   {
//     provider, profile, distanceMeters, durationSeconds,
//     coordinates: [{ lat, lon }, ...],
//     steps: [{ instruction, icon, street, distanceMeters, ... }],
//     start, end
//   }
//
// Truck routing later (low bridges, weight, hazmat, truck routes):
//   1. Point OSRM_URL and ROUTING_PROFILE in config.js at a
//      truck-aware server, or
//   2. Replace fetchRoute() in this file with another provider
//      that still returns the object above.
// Do not sprinkle routing-server URLs through app.js or the map.

import {
  OSRM_URL,
  ROUTE_DISCLAIMER,
  ROUTING_PROFILE,
  ROUTING_PROVIDER,
} from "./config.js";
import { formatManeuver, maneuverIcon, streetLabel } from "./nav.js";

export function buildRouteUrl(start, end, options = {}) {
  const base = String(options.baseUrl || OSRM_URL).replace(/\/$/, "");
  const profile = options.profile || ROUTING_PROFILE;
  const path = `${Number(start.lon)},${Number(start.lat)};${Number(end.lon)},${Number(end.lat)}`;
  const url = new URL(`${base}/route/v1/${profile}/${path}`);
  url.searchParams.set("overview", "full");
  url.searchParams.set("geometries", "geojson");
  url.searchParams.set("steps", "true");
  return url.toString();
}

function asLatLon(pair) {
  if (!Array.isArray(pair) || pair.length < 2) return null;
  const lon = Number(pair[0]);
  const lat = Number(pair[1]);
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
  return { lat, lon };
}

function parseStep(raw, index) {
  const maneuver = raw?.maneuver || {};
  const location = asLatLon(maneuver.location) || { lat: 0, lon: 0 };
  const step = {
    index,
    maneuverType: maneuver.type || "",
    modifier: maneuver.modifier || "",
    street: streetLabel({ name: raw?.name, ref: raw?.ref }),
    name: raw?.name || "",
    ref: raw?.ref || "",
    distanceMeters: Number(raw?.distance) || 0,
    durationSeconds: Number(raw?.duration) || 0,
    location,
    bearingAfter: Number(maneuver.bearing_after) || 0,
  };
  step.instruction = formatManeuver(step);
  step.icon = maneuverIcon(step);
  return step;
}

// Turn an OSRM JSON payload into the route object the map uses.
export function parseOsrmRoute(payload, start, end) {
  if (!payload || payload.code !== "Ok" || !Array.isArray(payload.routes) || !payload.routes[0]) {
    const reason = payload?.code === "NoRoute" ? "No driving route found between those points." : "";
    throw new Error(reason || "Could not get directions. Try again.");
  }
  const raw = payload.routes[0];
  const coordinates = (raw.geometry?.coordinates || [])
    .map(asLatLon)
    .filter(Boolean);
  if (coordinates.length < 2) {
    throw new Error("The routing server returned an empty path.");
  }
  const steps = [];
  for (const leg of raw.legs || []) {
    for (const step of leg.steps || []) {
      steps.push(parseStep(step, steps.length));
    }
  }
  return {
    provider: ROUTING_PROVIDER,
    profile: ROUTING_PROFILE,
    disclaimer: ROUTE_DISCLAIMER,
    distanceMeters: Number(raw.distance) || 0,
    durationSeconds: Number(raw.duration) || 0,
    coordinates,
    steps,
    start: { lat: Number(start.lat), lon: Number(start.lon), label: start.label || "" },
    end: { lat: Number(end.lat), lon: Number(end.lon), label: end.label || "" },
  };
}

export async function fetchRoute(start, end, options = {}) {
  if (!start || !end) throw new Error("Need a start and a destination.");
  const url = buildRouteUrl(start, end, options);
  const response = await fetch(url, {
    headers: { Accept: "application/json" },
    signal: options.signal,
  });
  if (response.status === 429) {
    throw new Error("The routing server is busy. Wait a moment and try again.");
  }
  if (!response.ok) {
    throw new Error("Could not get directions. Try again.");
  }
  const payload = await response.json();
  return parseOsrmRoute(payload, start, end);
}
