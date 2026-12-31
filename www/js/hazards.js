// Truck hazard tags from OpenStreetMap: low bridges, weight limits,
// and roads that ban trucks. Parsing lives here so the tests can
// check 13'6" and 4.1 m without opening a map.

// US trucks are often 13'6" (4.11 m). Show a warning at or below
// 14'6" so a close clearance still stands out, without painting
// every 16-foot interstate overpass.
export const LOW_CLEARANCE_METERS = 4.42;

// Federal gross weight is 80,000 lb, about 36.3 metric tons.
export const TRUCK_WEIGHT_TONS = 36;

const DRIVABLE = new Set([
  "motorway",
  "motorway_link",
  "trunk",
  "trunk_link",
  "primary",
  "primary_link",
  "secondary",
  "secondary_link",
  "tertiary",
  "tertiary_link",
  "unclassified",
  "residential",
  "living_street",
  "service",
  "road",
]);

export function parseMaxheight(value) {
  if (value == null) return null;
  const raw = String(value).trim().toLowerCase();
  if (!raw || raw === "default" || raw === "none" || raw === "below_default") return null;

  const feetInches = raw.match(/^(\d+(?:\.\d+)?)\s*(?:'|ft|feet)\s*(?:(\d+(?:\.\d+)?)\s*(?:"|''|in|inch|inches)?)?$/);
  if (feetInches) {
    const feet = Number(feetInches[1]);
    const inches = Number(feetInches[2] || 0);
    const meters = (feet + inches / 12) * 0.3048;
    return { meters, raw: String(value).trim() };
  }

  const metersMatch = raw.match(/^(\d+(?:\.\d+)?)\s*(m|meter|meters)?$/);
  if (metersMatch) {
    const meters = Number(metersMatch[1]);
    if (!Number.isFinite(meters) || meters <= 0) return null;
    return { meters, raw: String(value).trim() };
  }

  const cmMatch = raw.match(/^(\d+(?:\.\d+)?)\s*cm$/);
  if (cmMatch) {
    return { meters: Number(cmMatch[1]) / 100, raw: String(value).trim() };
  }
  return null;
}

export function formatClearance(parsed) {
  if (!parsed || !Number.isFinite(parsed.meters)) return "";
  const totalInches = parsed.meters / 0.0254;
  let feet = Math.floor(totalInches / 12);
  let inches = Math.round(totalInches - feet * 12);
  if (inches === 12) {
    feet += 1;
    inches = 0;
  }
  const meters = parsed.meters >= 10 ? parsed.meters.toFixed(0) : parsed.meters.toFixed(1);
  return `${feet}'${inches}" / ${meters}m`;
}

export function parseMaxweightTons(value) {
  if (value == null) return null;
  const raw = String(value).trim().toLowerCase();
  if (!raw || raw === "default" || raw === "none") return null;
  const match = raw.match(/^(\d+(?:\.\d+)?)\s*(t|ton|tons|kg|lb|lbs|st)?$/);
  if (!match) return null;
  const amount = Number(match[1]);
  if (!Number.isFinite(amount) || amount <= 0) return null;
  const unit = match[2] || "t";
  if (unit === "kg") return amount / 1000;
  if (unit === "lb" || unit === "lbs") return amount / 2204.6226218;
  if (unit === "st") return amount * 0.90718474;
  return amount;
}

export function isDrivableHighway(tags) {
  if (!tags?.highway) return true;
  return DRIVABLE.has(tags.highway);
}

export function isLowClearance(tags) {
  if (!tags || tags.maxheight == null) return false;
  if (!isDrivableHighway(tags) && tags.highway) return false;
  const parsed = parseMaxheight(tags.maxheight);
  if (!parsed) return false;
  return parsed.meters <= LOW_CLEARANCE_METERS;
}

export function isRestrictedRoad(tags) {
  if (!tags || !tags.highway || !DRIVABLE.has(tags.highway)) return false;
  if (tags.hgv === "no") return true;
  const tons = parseMaxweightTons(tags.maxweight);
  return tons != null && tons < TRUCK_WEIGHT_TONS;
}

export function restrictionReason(tags) {
  if (!tags) return "";
  const bits = [];
  if (tags.hgv === "no") bits.push("Trucks not allowed (hgv=no)");
  const tons = parseMaxweightTons(tags.maxweight);
  if (tons != null && tons < TRUCK_WEIGHT_TONS) {
    bits.push(`Weight limit ${tags.maxweight}`);
  }
  return bits.join(" · ");
}

export function clearanceBadge(tags) {
  const parsed = parseMaxheight(tags?.maxheight);
  if (!parsed) return "";
  return formatClearance(parsed);
}

// OSM often tags the same underpass on the bridge and on the road
// under it. Keep one badge per height when those copies sit together.
export function dedupeClearances(hazards) {
  const kept = [];
  for (const hazard of hazards) {
    if (hazard.category !== "low_clearance") {
      kept.push(hazard);
      continue;
    }
    const badge = clearanceBadge(hazard.tags);
    const duplicate = kept.find((other) => {
      if (other.category !== "low_clearance") return false;
      if (clearanceBadge(other.tags) !== badge) return false;
      return metersBetween(other, hazard) <= 80;
    });
    if (!duplicate) kept.push(hazard);
  }
  return kept;
}

function metersBetween(a, b) {
  const earth = 6371000;
  const toRadians = (degrees) => (degrees * Math.PI) / 180;
  const dLat = toRadians(b.lat - a.lat);
  const dLon = toRadians(b.lon - a.lon);
  const lat1 = toRadians(a.lat);
  const lat2 = toRadians(b.lat);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLon / 2) ** 2;
  return 2 * earth * Math.asin(Math.min(1, Math.sqrt(h)));
}
