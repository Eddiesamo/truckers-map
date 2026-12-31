// Turn one OpenStreetMap element into a place, merge duplicates,
// and decide what the popup card says.

import { brandFor } from "./brands.js";
import { categoryById, categoryFor, hazardIdsFor } from "./categories.js";
import { DEDUPE_METERS } from "./config.js";
import {
  clearanceBadge,
  isLowClearance,
  isRestrictedRoad,
  parseMaxheight,
  restrictionReason,
} from "./hazards.js";

function geometryFromElement(element) {
  if (Array.isArray(element.geometry) && element.geometry.length) {
    return element.geometry
      .map((point) => ({ lat: Number(point.lat), lon: Number(point.lon) }))
      .filter((point) => Number.isFinite(point.lat) && Number.isFinite(point.lon));
  }
  return null;
}

function centerOf(element, geometry) {
  const lat = element.lat ?? element.center?.lat;
  const lon = element.lon ?? element.center?.lon;
  if (Number.isFinite(lat) && Number.isFinite(lon)) return { lat, lon };
  if (geometry?.length) {
    const mid = geometry[Math.floor(geometry.length / 2)];
    return { lat: mid.lat, lon: mid.lon };
  }
  return null;
}

export function elementToPlace(element) {
  if (!element || !element.tags) return null;
  const geometry = geometryFromElement(element);
  const center = centerOf(element, geometry);
  if (!center) return null;
  const category = categoryFor(element.tags);
  if (!category) return null;
  return {
    id: `${element.type}/${element.id}`,
    category,
    kind: "place",
    lat: center.lat,
    lon: center.lon,
    geometry,
    tags: { ...element.tags },
  };
}

// One OSM way can be both hgv=no and maxheight. Return one overlay
// object per matching hazard layer so each toggle can hide its own.
export function elementToHazards(element) {
  if (!element || !element.tags) return [];
  const geometry = geometryFromElement(element);
  const center = centerOf(element, geometry);
  if (!center) return [];
  return hazardIdsFor(element.tags).map((category) => ({
    id: `${element.type}/${element.id}/${category}`,
    category,
    kind: "hazard",
    lat: center.lat,
    lon: center.lon,
    geometry,
    tags: { ...element.tags },
  }));
}

// Stops a driver can actually use on this run: truck stops, parking,
// fuel, rest areas, and scales that sit close to the drawn route.
export function placesAlongRoute(places, coordinates, options = {}) {
  const categories = options.categories || ["truck_stop", "parking", "rest_area", "weigh_station"];
  const maxMeters = options.maxMeters ?? 3200;
  const limit = options.limit ?? 5;
  if (!places?.length || !coordinates?.length) return [];
  const step = Math.max(1, Math.floor(coordinates.length / 80));
  const samples = [];
  for (let i = 0; i < coordinates.length; i += step) samples.push({ point: coordinates[i], index: i });
  if (samples[samples.length - 1].index !== coordinates.length - 1) {
    samples.push({ point: coordinates[coordinates.length - 1], index: coordinates.length - 1 });
  }
  const hits = [];
  for (const place of places) {
    if (!categories.includes(place.category)) continue;
    let best = Infinity;
    let along = 0;
    for (const sample of samples) {
      const meters = metersBetween(place, sample.point);
      if (meters < best) {
        best = meters;
        along = sample.index;
      }
    }
    if (best <= maxMeters) hits.push({ place, meters: best, along });
  }
  hits.sort((a, b) => a.along - b.along || a.meters - b.meters);
  return hits.slice(0, limit);
}

export function metersBetween(a, b) {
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

function labelOf(place) {
  return (place.tags.brand || place.tags.name || "").trim().toLowerCase();
}

function sameChain(a, b) {
  const left = brandFor(a);
  const right = brandFor(b);
  return Boolean(left && right && left.id === right.id);
}

function namesConflict(a, b) {
  const left = labelOf(a);
  const right = labelOf(b);
  if (!left || !right) return false;
  return left !== right;
}

function richness(place) {
  const tags = place.tags;
  let score = 0;
  if (tags.name) score += 5;
  if (tags.brand) score += 3;
  if (tags.operator) score += 1;
  if (tags.phone || tags["contact:phone"]) score += 1;
  if (tags.website || tags["contact:website"]) score += 1;
  if (tags.highway === "services") score += 2;
  return score;
}

function mergeTags(primary, secondary) {
  const merged = { ...secondary, ...primary };
  for (const [key, value] of Object.entries(secondary)) {
    if (merged[key] == null || merged[key] === "") merged[key] = value;
  }
  return merged;
}

// OpenStreetMap often draws a truck stop twice (the lot, and the
// fuel desk). Keep the copy that has a name, and don't merge two
// different brands that happen to sit on the same exit.
export function dedupePlaces(places) {
  const kept = [];
  for (const place of places) {
    if (place.kind === "hazard") {
      kept.push(place);
      continue;
    }
    const limit = DEDUPE_METERS[place.category] ?? 40;
    const neighborIndex = kept.findIndex((other) => {
      if (other.category !== place.category) return false;
      // The same chain is often mapped twice under slightly different
      // names, such as "Pilot" and "Pilot Travel Center".
      if (namesConflict(other, place) && !sameChain(other, place)) return false;
      return metersBetween(other, place) <= limit;
    });
    if (neighborIndex === -1) {
      kept.push(place);
      continue;
    }
    const neighbor = kept[neighborIndex];
    const placeWins = richness(place) > richness(neighbor);
    const winner = placeWins ? { ...place } : neighbor;
    const loser = placeWins ? neighbor : place;
    winner.tags = mergeTags(winner.tags, loser.tags);
    kept[neighborIndex] = winner;
  }
  return kept;
}

export function safeHttpUrl(value) {
  if (!value) return "";
  try {
    const url = new URL(value);
    if (url.protocol === "http:" || url.protocol === "https:") return url.href;
  } catch {
    return "";
  }
  return "";
}

export function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (character) => {
    switch (character) {
      case "&":
        return "&amp;";
      case "<":
        return "&lt;";
      case ">":
        return "&gt;";
      case '"':
        return "&quot;";
      default:
        return "&#39;";
    }
  });
}

function formatAddress(tags) {
  const street = [tags["addr:housenumber"], tags["addr:street"]].filter(Boolean).join(" ");
  const city = [tags["addr:city"], tags["addr:state"]].filter(Boolean).join(", ");
  return [street, city, tags["addr:postcode"]].filter(Boolean).join(", ");
}

function collectFacts(tags, category) {
  const facts = [];
  if (tags["fuel:hgv_diesel"] === "yes") facts.push("Truck diesel");
  else if (tags["fuel:diesel"] === "yes") facts.push("Diesel");
  if (tags["fuel:biodiesel"] === "yes") facts.push("Biodiesel");
  if (tags.hgv === "designated") facts.push("Trucks designated");
  else if (tags.hgv === "yes" && category !== "truck_stop") facts.push("Trucks welcome");
  if (tags.shower === "yes" || tags.showers === "yes") facts.push("Showers");
  const hours = tags.opening_hours || "";
  if (/24\s*\/\s*7/i.test(hours) || /24\s*hours/i.test(hours)) facts.push("Open 24/7");
  else if (hours) facts.push(`Hours: ${hours}`);
  if (tags["capacity:hgv"]) facts.push(`${tags["capacity:hgv"]} truck spaces`);
  else if (tags.capacity && category === "parking") facts.push(`${tags.capacity} spaces`);
  if (tags.toilets === "yes") facts.push("Restrooms");
  if (tags.compressed_air === "yes") facts.push("Air");
  if (tags.restaurant === "yes" || tags.food === "yes") facts.push("Food");
  if (
    tags.internet_access === "wlan" ||
    tags.internet_access === "yes" ||
    tags.wifi === "yes"
  ) {
    facts.push("Wi-Fi");
  }
  if (tags.hgv === "no") facts.push("No trucks");
  if (tags.maxweight) facts.push(`Max weight ${tags.maxweight}`);
  if (tags.maxheight) {
    const badge = clearanceBadge(tags);
    facts.push(badge ? `Clearance ${badge}` : `Clearance ${tags.maxheight}`);
  }
  if (tags.highway && category === "restricted_road") facts.push(tags.highway.replaceAll("_", " "));
  if (tags.ref && String(tags.ref).length <= 12) facts.push(`#${tags.ref}`);
  return facts;
}

export function phoneHref(phone) {
  const cleaned = String(phone).replace(/[^\d+]/g, "");
  if (cleaned.replace(/\D/g, "").length < 7) return "";
  return `tel:${cleaned}`;
}

function hazardTitle(place) {
  const tags = place.tags || {};
  if (place.category === "low_clearance") {
    return tags.name || tags.ref || "Low clearance";
  }
  if (place.category === "restricted_road") {
    return tags.name || tags.ref || "Truck-restricted road";
  }
  return tags.name || tags.brand || tags.operator || "";
}

function placeTitle(place) {
  const named = hazardTitle(place);
  if (named) return named;
  if (place.category === "truck_stop") return "Truck stop";
  const category = categoryById(place.category);
  return category ? category.label.replace(/s$/, "") : "Place";
}

export function showerLabel(tags = {}) {
  if (tags.shower_label) return tags.shower_label;
  const value = String(tags.shower || tags.showers || "").toLowerCase();
  if (value === "no") return "No showers";
  if (value.startsWith("yes")) return "Showers";
  return "";
}

export function stopAmenities(tags = {}) {
  const showers = showerLabel(tags);
  const parking = tags.parking_label || (tags["capacity:hgv"] ? `${tags["capacity:hgv"]} truck spaces` : "");
  const diesel = tags.diesel_label || (tags["fuel:hgv_diesel"] === "yes" || tags["fuel:diesel"] === "yes" ? "Diesel" : "");
  return [
    { label: parking || "Parking unknown", on: Boolean(parking) },
    { label: showers || "Showers unknown", on: showers === "Showers" },
    { label: diesel || "Diesel unknown", on: Boolean(diesel) },
  ];
}

export function nearbyStopBits({ distance, diesel, parking, showers } = {}) {
  const bits = [distance, diesel, parking];
  if (showers === "Showers" || showers === "No showers") bits.push(showers);
  return bits.filter(Boolean);
}

export function nearestTruckStops(places, origin, limit = 5, maxMeters = 65000) {
  if (!origin || !places?.length) return [];
  return places
    .filter((place) => place.category === "truck_stop")
    .map((place) => ({ place, meters: metersBetween(origin, place) }))
    .filter((hit) => hit.meters <= maxMeters)
    .sort((a, b) => a.meters - b.meters)
    .slice(0, limit);
}

function hazardWarning(place) {
  const tags = place.tags || {};
  if (place.category === "low_clearance" || isLowClearance(tags)) {
    const badge = clearanceBadge(tags);
    const parsed = parseMaxheight(tags.maxheight);
    if (badge) {
      return `Low clearance ${badge}. Do not enter if the truck is taller than the posted height.`;
    }
    if (parsed) return "Low clearance. Check the posted height before you enter.";
    return "Height limit tagged on this road or bridge.";
  }
  if (place.category === "restricted_road" || isRestrictedRoad(tags)) {
    return restrictionReason(tags) || "This road is tagged as restricted for trucks.";
  }
  return "";
}

// Plain data for the place card. The card itself is in details.js.
export function formatPlace(place) {
  const category = categoryById(place.category);
  const tags = place.tags || {};
  const hazard = category?.kind === "hazard";
  const fallback = category ? `Unnamed ${category.label.toLowerCase()}` : "Unnamed place";
  const title = hazard ? hazardTitle(place) || fallback : placeTitle(place);
  const brandBits = [];
  if (tags.brand && tags.brand !== title) brandBits.push(tags.brand);
  if (tags.operator && tags.operator !== title && tags.operator !== tags.brand) {
    brandBits.push(tags.operator);
  }
  const facts = collectFacts(tags, place.category);
  const lat = Number(place.lat).toFixed(6);
  const lon = Number(place.lon).toFixed(6);
  const [osmType, osmId] = String(place.id).split("/");
  const warning = hazard ? hazardWarning(place) : "";
  return {
    id: place.id,
    title,
    kicker: category ? category.label : "Place",
    color: category ? category.color : "#142033",
    brandLine: brandBits.join(" · "),
    address: formatAddress(tags),
    facts,
    amenities: place.category === "truck_stop" ? stopAmenities(tags) : [],
    warning,
    canNavigate: !hazard,
    badge: place.category === "low_clearance" ? clearanceBadge(tags) : "",
    emptyNote: facts.length
      ? ""
      : hazard
        ? "OpenStreetMap has the restriction tag, but no extra details."
        : place.category === "truck_stop"
          ? "Parking, showers, and diesel are not tagged for this stop yet."
          : place.category === "weigh_station"
            ? "Driver reports decide whether this scale is open or closed."
            : "No diesel, shower, parking-count, or hours tags on this place.",
    phone: tags.phone || tags["contact:phone"] || "",
    website: safeHttpUrl(tags.website || tags["contact:website"] || ""),
    osmUrl: osmType && osmId ? `https://www.openstreetmap.org/${osmType}/${osmId}` : "",
  };
}
