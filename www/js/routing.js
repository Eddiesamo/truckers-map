// Isolated routing layer. Prefers the public Valhalla truck profile
// so height, weight, length, width, and hazmat settings can shape
// the line. If that server fails, falls back to the public OSRM
// car route. The rest of the app only reads the route object:
//
//   {
//     provider, profile, distanceMeters, durationSeconds,
//     coordinates: [{ lat, lon }, ...],
//     steps: [{ instruction, icon, street, distanceMeters, ... }],
//     start, end
//   }

import {
  OSRM_URL,
  ROUTE_DISCLAIMER,
  ROUTING_PROFILE,
  ROUTING_PROVIDER,
  TRUCK_ROUTE_DISCLAIMER,
  VALHALLA_URL,
} from "./config.js";
import { formatManeuver, maneuverIcon, streetLabel } from "./nav.js";
import { loadTruckProfile, profileToMetric } from "./truck-profile.js";

export function buildRouteUrl(start, end, options = {}) {
  const base = String(options.baseUrl || OSRM_URL).replace(/\/$/, "");
  const profile = options.profile || ROUTING_PROFILE;
  const points = [start, ...(options.stops || []), end];
  const path = points.map((point) => `${Number(point.lon)},${Number(point.lat)}`).join(";");
  const url = new URL(`${base}/route/v1/${profile}/${path}`);
  url.searchParams.set("overview", "full");
  url.searchParams.set("geometries", "geojson");
  url.searchParams.set("steps", "true");
  return url.toString();
}

export function buildValhallaBody(start, end, profile, stops = []) {
  const truck = profileToMetric(profile || loadTruckProfile());
  const points = [start, ...(stops || []), end];
  return {
    locations: points.map((point) => ({ lat: Number(point.lat), lon: Number(point.lon) })),
    costing: "truck",
    costing_options: {
      truck: {
        height: Number(truck.heightM.toFixed(2)),
        width: Number(truck.widthM.toFixed(2)),
        length: Number(truck.lengthM.toFixed(2)),
        weight: Number(truck.weightTons.toFixed(2)),
        axle_load: Number(truck.axleLoadTons.toFixed(2)),
        hazmat: Boolean(truck.hazmat),
      },
    },
    directions_options: { units: "kilometers", language: "en-US" },
  };
}

function asLatLon(pair) {
  if (!Array.isArray(pair) || pair.length < 2) return null;
  const lon = Number(pair[0]);
  const lat = Number(pair[1]);
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
  return { lat, lon };
}

// Valhalla shapes are encoded polylines with 6 decimal places.
export function decodePolyline(encoded, precision = 6) {
  if (!encoded) return [];
  let index = 0;
  let lat = 0;
  let lon = 0;
  const coordinates = [];
  const factor = 10 ** precision;
  while (index < encoded.length) {
    let result = 0;
    let shift = 0;
    let byte;
    do {
      byte = encoded.charCodeAt(index++) - 63;
      result |= (byte & 0x1f) << shift;
      shift += 5;
    } while (byte >= 0x20);
    lat += result & 1 ? ~(result >> 1) : result >> 1;

    result = 0;
    shift = 0;
    do {
      byte = encoded.charCodeAt(index++) - 63;
      result |= (byte & 0x1f) << shift;
      shift += 5;
    } while (byte >= 0x20);
    lon += result & 1 ? ~(result >> 1) : result >> 1;
    coordinates.push({ lat: lat / factor, lon: lon / factor });
  }
  return coordinates;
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

export function parseOsrmRoute(payload, start, end) {
  if (!payload || payload.code !== "Ok" || !Array.isArray(payload.routes) || !payload.routes[0]) {
    const reason = payload?.code === "NoRoute" ? "No driving route found between those points." : "";
    throw new Error(reason || "Could not get directions. Try again.");
  }
  const raw = payload.routes[0];
  const coordinates = (raw.geometry?.coordinates || []).map(asLatLon).filter(Boolean);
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

function valhallaManeuver(type) {
  switch (Number(type)) {
    case 1:
    case 2:
    case 3:
      return { maneuverType: "depart", modifier: type === 2 ? "right" : type === 3 ? "left" : "straight" };
    case 4:
    case 5:
    case 6:
      return { maneuverType: "arrive", modifier: type === 5 ? "right" : type === 6 ? "left" : "" };
    case 9:
      return { maneuverType: "turn", modifier: "slight right" };
    case 10:
      return { maneuverType: "turn", modifier: "right" };
    case 11:
      return { maneuverType: "turn", modifier: "sharp right" };
    case 12:
    case 13:
      return { maneuverType: "turn", modifier: "uturn" };
    case 14:
      return { maneuverType: "turn", modifier: "sharp left" };
    case 15:
      return { maneuverType: "turn", modifier: "left" };
    case 16:
      return { maneuverType: "turn", modifier: "slight left" };
    case 17:
      return { maneuverType: "on ramp", modifier: "straight" };
    case 18:
      return { maneuverType: "on ramp", modifier: "right" };
    case 19:
      return { maneuverType: "on ramp", modifier: "left" };
    case 20:
      return { maneuverType: "off ramp", modifier: "right" };
    case 21:
      return { maneuverType: "off ramp", modifier: "left" };
    case 23:
      return { maneuverType: "fork", modifier: "right" };
    case 24:
      return { maneuverType: "fork", modifier: "left" };
    case 25:
    case 37:
    case 38:
      return { maneuverType: "merge", modifier: type === 38 ? "left" : "right" };
    case 26:
      return { maneuverType: "roundabout", modifier: "" };
    case 27:
      return { maneuverType: "exit roundabout", modifier: "" };
    default:
      return { maneuverType: "continue", modifier: "straight" };
  }
}

export function parseValhallaRoute(payload, start, end) {
  const trip = payload?.trip;
  const legs = trip?.legs || [];
  if (!trip || trip.status !== 0 || !legs.length) {
    throw new Error(trip?.status_message || "Could not get a truck route. Try again.");
  }
  const coordinates = [];
  const maneuvers = [];
  for (const leg of legs) {
    const piece = decodePolyline(leg.shape, 6);
    const offset = coordinates.length ? coordinates.length - 1 : 0;
    coordinates.push(...(coordinates.length ? piece.slice(1) : piece));
    for (const raw of leg.maneuvers || []) {
      maneuvers.push({ raw, offset });
    }
  }
  if (coordinates.length < 2) {
    throw new Error("The truck routing server returned an empty path.");
  }
  const steps = maneuvers.map(({ raw, offset }, index) => {
    const mapped = valhallaManeuver(raw.type);
    const street = streetLabel({
      name: (raw.street_names || []).join(" / "),
      ref: "",
    });
    const begin = coordinates[(raw.begin_shape_index || 0) + offset] || coordinates[0];
    const step = {
      index,
      maneuverType: mapped.maneuverType,
      modifier: mapped.modifier,
      street,
      name: street,
      ref: "",
      distanceMeters: (Number(raw.length) || 0) * 1000,
      durationSeconds: Number(raw.time) || 0,
      location: begin,
      bearingAfter: 0,
      instruction: raw.instruction || "",
    };
    if (!step.instruction) step.instruction = formatManeuver(step);
    step.icon = maneuverIcon(step);
    return step;
  });
  return {
    provider: "valhalla",
    profile: "truck",
    disclaimer: TRUCK_ROUTE_DISCLAIMER,
    distanceMeters: (Number(trip.summary?.length) || 0) * 1000,
    durationSeconds: Number(trip.summary?.time) || 0,
    coordinates,
    steps,
    start: { lat: Number(start.lat), lon: Number(start.lon), label: start.label || "" },
    end: { lat: Number(end.lat), lon: Number(end.lon), label: end.label || "" },
  };
}

async function fetchOsrm(start, end, options) {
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
  return parseOsrmRoute(await response.json(), start, end);
}

async function fetchValhalla(start, end, options) {
  const response = await fetch(options.valhallaUrl || VALHALLA_URL, {
    method: "POST",
    headers: {
      Accept: "application/json",
      "Content-Type": "application/json",
      "X-Client-Id": "truckers-map",
    },
    body: JSON.stringify(buildValhallaBody(start, end, options.truckProfile, options.stops)),
    signal: options.signal,
  });
  if (response.status === 429) {
    throw new Error("The truck routing server is busy. Wait a moment and try again.");
  }
  if (!response.ok) {
    throw new Error("Could not get a truck route. Try again.");
  }
  return parseValhallaRoute(await response.json(), start, end);
}

export async function fetchRoute(start, end, options = {}) {
  if (!start || !end) throw new Error("Need a start and a destination.");
  const timed = options.signal ? options : { ...options, signal: AbortSignal.timeout(8000) };
  try {
    return await fetchValhalla(start, end, timed);
  } catch (error) {
    if (error.name === "AbortError") throw error;
    const fallback = await fetchOsrm(start, end, timed);
    fallback.disclaimer = ROUTE_DISCLAIMER;
    fallback.fallbackFrom = "valhalla";
    return fallback;
  }
}
