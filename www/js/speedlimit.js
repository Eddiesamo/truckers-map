// Look up a posted speed limit near the truck. Only a tagged
// maxspeed counts as reliable. If OpenStreetMap has no tag, the
// HUD hides the limit sign instead of guessing.

import { OVERPASS_ENDPOINTS, REQUEST_GAP_MS } from "./config.js";

let lastRequestAt = 0;
let lastLookup = null;

export function parseMaxspeedMph(value) {
  if (value == null) return null;
  const raw = String(value).trim().toLowerCase();
  if (!raw || raw === "none" || raw === "signals" || raw === "walk" || raw === "variable") {
    return null;
  }
  const match = raw.match(/^(\d+(?:\.\d+)?)\s*(mph|kmh|km\/h)?$/);
  if (!match) return null;
  const amount = Number(match[1]);
  if (!Number.isFinite(amount) || amount <= 0) return null;
  const unit = match[2] || "kmh";
  const mph = unit === "mph" ? amount : amount * 0.621371;
  return Math.round(mph);
}

export function pickSpeedLimit(elements, roadName) {
  const named = [];
  const any = [];
  const needle = String(roadName || "").toLowerCase();
  for (const element of elements || []) {
    const mph = parseMaxspeedMph(element?.tags?.maxspeed);
    if (mph == null) continue;
    const label = [element.tags.name, element.tags.ref].filter(Boolean).join(" ").toLowerCase();
    const item = { mph, name: element.tags.name || element.tags.ref || "", tags: element.tags };
    any.push(item);
    if (needle && label && (label.includes(needle) || needle.includes(label))) named.push(item);
  }
  const pool = named.length ? named : any;
  if (!pool.length) return null;
  // If nearby tagged roads disagree, do not show a limit.
  const unique = [...new Set(pool.map((item) => item.mph))];
  if (unique.length > 1 && !named.length) return null;
  return pool[0];
}

export async function lookupSpeedLimit(lat, lon, roadName, { signal } = {}) {
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
  if (
    lastLookup &&
    Date.now() - lastLookup.at < 12000 &&
    Math.abs(lastLookup.lat - lat) < 0.001 &&
    Math.abs(lastLookup.lon - lon) < 0.001
  ) {
    return lastLookup.limit;
  }

  const wait = REQUEST_GAP_MS - (Date.now() - lastRequestAt);
  if (wait > 0) await sleep(wait, signal);
  lastRequestAt = Date.now();

  const query = `/* Truckers Map speed */\n[out:json][timeout:15];\nway(around:40,${lat.toFixed(5)},${lon.toFixed(5)})["highway"]["maxspeed"];\nout tags;`;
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
      const payload = await response.json();
      const limit = pickSpeedLimit(payload.elements || [], roadName);
      lastLookup = { lat, lon, at: Date.now(), limit };
      return limit;
    } catch (error) {
      if (error.name === "AbortError") throw error;
    }
  }
  return lastLookup?.limit || null;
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
