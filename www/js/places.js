// Turn one OpenStreetMap element into a place, merge duplicates,
// and decide what the popup card says.

import { categoryById, categoryFor } from "./categories.js";
import { DEDUPE_METERS } from "./config.js";

export function elementToPlace(element) {
  if (!element || !element.tags) return null;
  const lat = element.lat ?? element.center?.lat;
  const lon = element.lon ?? element.center?.lon;
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
  const category = categoryFor(element.tags);
  if (!category) return null;
  return {
    id: `${element.type}/${element.id}`,
    category,
    lat,
    lon,
    tags: { ...element.tags },
  };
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
    const limit = DEDUPE_METERS[place.category] ?? 40;
    const neighborIndex = kept.findIndex((other) => {
      if (other.category !== place.category) return false;
      if (namesConflict(other, place)) return false;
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
  if (tags.ref && String(tags.ref).length <= 12) facts.push(`#${tags.ref}`);
  return facts;
}

export function phoneHref(phone) {
  const cleaned = String(phone).replace(/[^\d+]/g, "");
  if (cleaned.replace(/\D/g, "").length < 7) return "";
  return `tel:${cleaned}`;
}

// Plain data for the place card. The card itself is in details.js.
export function formatPlace(place) {
  const category = categoryById(place.category);
  const tags = place.tags || {};
  const fallback = category ? `Unnamed ${category.label.toLowerCase()}` : "Unnamed place";
  const title = tags.name || tags.brand || tags.operator || fallback;
  const brandBits = [];
  if (tags.brand && tags.brand !== title) brandBits.push(tags.brand);
  if (tags.operator && tags.operator !== title && tags.operator !== tags.brand) {
    brandBits.push(tags.operator);
  }
  const facts = collectFacts(tags, place.category);
  const lat = Number(place.lat).toFixed(6);
  const lon = Number(place.lon).toFixed(6);
  const [osmType, osmId] = String(place.id).split("/");
  return {
    id: place.id,
    title,
    kicker: category ? category.label : "Place",
    color: category ? category.color : "#142033",
    brandLine: brandBits.join(" · "),
    address: formatAddress(tags),
    facts,
    emptyNote: facts.length
      ? ""
      : "No diesel, shower, parking-count, or hours tags on this place.",
    phone: tags.phone || tags["contact:phone"] || "",
    website: safeHttpUrl(tags.website || tags["contact:website"] || ""),
    googleUrl: `https://www.google.com/maps/dir/?api=1&destination=${lat},${lon}`,
    appleUrl: `https://maps.apple.com/?daddr=${lat},${lon}&dirflg=d`,
    osmUrl: osmType && osmId ? `https://www.openstreetmap.org/${osmType}/${osmId}` : "",
  };
}
