// After a route is drawn, check OpenStreetMap for posted limits
// that conflict with the saved truck profile. Valhalla already
// tries to avoid these. This is a second look, not a substitute
// for road signs.

import { OVERPASS_ENDPOINTS, REQUEST_GAP_MS } from "./config.js";
import { parseMaxheight, parseMaxweightTons } from "./hazards.js";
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
      name: element.tags?.name || element.tags?.ref || "Restricted road",
      reasons,
      tags: element.tags,
    });
  }
  return found;
}

function sampleRoute(coordinates, maxPoints = 24) {
  if (!coordinates?.length) return [];
  if (coordinates.length <= maxPoints) return coordinates;
  const step = (coordinates.length - 1) / (maxPoints - 1);
  const points = [];
  for (let i = 0; i < maxPoints; i += 1) {
    points.push(coordinates[Math.round(i * step)]);
  }
  return points;
}

export async function checkRouteRestrictions(route, profile, { signal } = {}) {
  const points = sampleRoute(route?.coordinates || []);
  if (points.length < 2) return [];
  const line = points.map((point) => `${point.lat.toFixed(5)},${point.lon.toFixed(5)}`).join(",");
  const query = `/* Truckers Map restrictions */\n[out:json][timeout:25];\n(\n  way(around:35,${line})["highway"]["maxheight"];\n  way(around:35,${line})["highway"]["maxweight"];\n  way(around:35,${line})["highway"]["maxwidth"];\n  way(around:35,${line})["highway"]["maxlength"];\n  way(around:35,${line})["highway"]["hgv"="no"];\n  way(around:35,${line})["highway"]["hazmat"="no"];\n);\nout tags;`;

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
      const payload = await response.json();
      return conflictsFromElements(payload.elements || [], profile);
    } catch (error) {
      if (error.name === "AbortError") throw error;
    }
  }
  return [];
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
