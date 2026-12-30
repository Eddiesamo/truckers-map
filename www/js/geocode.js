// City and address search.
//
// Live typing uses Photon, the OpenStreetMap geocoder built for
// search-as-you-type. Nominatim stays as the fallback when the
// driver presses Search, because its public server asks apps not
// to send a request on every keystroke.

import { NOMINATIM_URL, PHOTON_URL, REQUEST_GAP_MS } from "./config.js";

let lastRequestAt = 0;

function sleep(ms) {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

export async function searchPlaces(query, bbox) {
  const text = query.trim();
  if (!text) return [];
  return suggestPlaces(text, { bbox, limit: 6 });
}

let photonUnavailable = false;

export async function suggestPlaces(query, options = {}) {
  const text = String(query || "").trim();
  if (text.length < 2) return [];

  if (!photonUnavailable) {
    try {
      const photon = await photonSuggest(text, options);
      if (photon.length) return rankSuggestions(text, photon);
    } catch (error) {
      if (error?.name === "AbortError" && options.signal?.aborted) throw error;
      photonUnavailable = true;
    }
  }
  return rankSuggestions(text, await nominatimSearch(text, options.bbox, options.signal));
}

async function photonSuggest(text, options) {
  const url = new URL(PHOTON_URL);
  url.searchParams.set("q", text);
  url.searchParams.set("limit", String(options.limit || 8));
  url.searchParams.set("lang", "en");
  if (Number.isFinite(options.lat) && Number.isFinite(options.lon)) {
    url.searchParams.set("lat", String(options.lat));
    url.searchParams.set("lon", String(options.lon));
  }
  if (options.bbox) {
    const { west, south, east, north } = options.bbox;
    if ([west, south, east, north].every(Number.isFinite)) {
      url.searchParams.set("bbox", `${west},${south},${east},${north}`);
    }
  }

  const timeout = AbortSignal.timeout(900);
  const signal = options.signal ? AbortSignal.any([options.signal, timeout]) : timeout;
  const response = await fetch(url, {
    headers: { Accept: "application/json" },
    signal,
  });
  if (!response.ok) throw new Error("Address suggestions failed.");
  const payload = await response.json();
  const features = Array.isArray(payload?.features) ? payload.features : [];
  return features.map(formatPhotonFeature).filter(Boolean);
}

export function formatPhotonFeature(feature) {
  const props = feature?.properties || {};
  const coords = feature?.geometry?.coordinates;
  const lon = Number(coords?.[0]);
  const lat = Number(coords?.[1]);
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;

  const street = [props.housenumber, props.street].filter(Boolean).join(" ");
  const title = props.name || street || props.city || props.state || "Unnamed place";
  const subtitle = [street && props.name ? street : "", props.city || props.locality || props.district, props.state, props.postcode]
    .filter(Boolean)
    .join(", ");
  const label = [title, props.name && props.name !== title ? props.name : "", subtitle, props.country]
    .filter(Boolean)
    .join(", ");

  return {
    label,
    title,
    subtitle,
    lat,
    lon,
    kind: props.type || props.osm_value || "",
    category: props.osm_key || "",
    importance: photonImportance(props),
  };
}

export function splitPlaceLabel(label) {
  const parts = String(label || "")
    .split(",")
    .map((part) => part.trim())
    .filter(Boolean);
  return {
    title: parts[0] || "Unnamed place",
    subtitle: parts.slice(1, 4).join(", "),
  };
}

// Keep the current list useful while the next lookup is in flight.
// Extra typed letters should narrow the matches, not blank the box.
export function refineSuggestions(results, query) {
  const tokens = tokenize(query);
  if (!tokens.length) return results || [];
  const kept = (results || []).filter((result) => {
    const haystack = `${result.title || ""} ${result.subtitle || ""} ${result.label || ""}`.toLowerCase();
    return tokens.every((token) => tokenMatches(haystack, token));
  });
  return kept;
}

export function rankSuggestions(query, results) {
  const tokens = tokenize(query);
  const addressQuery = /^\d/.test(String(query || "").trim());
  return [...(results || [])].sort(
    (a, b) => suggestionScore(tokens, b, addressQuery) - suggestionScore(tokens, a, addressQuery)
  );
}

function suggestionScore(tokens, result, addressQuery) {
  const title = String(result.title || "").toLowerCase();
  const subtitle = String(result.subtitle || "").toLowerCase();
  const haystack = `${title} ${subtitle}`;
  let score = result.importance || 0;
  let matched = 0;
  for (const token of tokens) {
    const aliases = stateAliases(token);
    const hit = aliases.some((alias) => tokenMatches(haystack, alias));
    if (hit) matched += 1;
    if (aliases.some((alias) => tokenMatches(title, alias))) score += addressQuery ? 1 : 3;
    if (aliases.some((alias) => tokenMatches(subtitle, alias))) score += 4;
  }
  score += matched * 8;
  if (!addressQuery && (result.kind === "city" || result.kind === "town" || result.category === "place")) score += 6;
  if (result.kind === "house" || result.category === "place") score += 1;
  if (result.kind === "truck_stop") score -= 1;
  return score;
}

const STATE_NAMES = {
  al: "alabama", ak: "alaska", az: "arizona", ar: "arkansas", ca: "california",
  co: "colorado", ct: "connecticut", de: "delaware", dc: "district of columbia",
  fl: "florida", ga: "georgia", hi: "hawaii", id: "idaho", il: "illinois",
  in: "indiana", ia: "iowa", ks: "kansas", ky: "kentucky", la: "louisiana",
  me: "maine", md: "maryland", ma: "massachusetts", mi: "michigan", mn: "minnesota",
  ms: "mississippi", mo: "missouri", mt: "montana", ne: "nebraska", nv: "nevada",
  nh: "new hampshire", nj: "new jersey", nm: "new mexico", ny: "new york",
  nc: "north carolina", nd: "north dakota", oh: "ohio", ok: "oklahoma", or: "oregon",
  pa: "pennsylvania", ri: "rhode island", sc: "south carolina", sd: "south dakota",
  tn: "tennessee", tx: "texas", ut: "utah", vt: "vermont", va: "virginia",
  wa: "washington", wv: "west virginia", wi: "wisconsin", wy: "wyoming",
};

function stateAliases(token) {
  const name = STATE_NAMES[token];
  return name ? [token, name] : [token];
}

export function mergeSuggestions(...groups) {
  const seen = new Set();
  const merged = [];
  for (const group of groups) {
    for (const result of group || []) {
      if (!result || !Number.isFinite(result.lat) || !Number.isFinite(result.lon)) continue;
      const key = `${result.lat.toFixed(4)},${result.lon.toFixed(4)},${(result.title || result.label || "").toLowerCase()}`;
      if (seen.has(key)) continue;
      seen.add(key);
      merged.push(result);
    }
  }
  return merged;
}

export function localStopSuggestions(query, places, origin, limit = 4) {
  const tokens = tokenize(query);
  if (!tokens.length || !places?.length) return [];
  // A street address should not fill the list with truck stops.
  if (/^\d/.test(String(query || "").trim())) return [];
  const hits = [];
  for (const place of places) {
    const tags = place.tags || {};
    const haystack = [tags.name, tags.brand, tags.operator, tags["addr:city"], tags["addr:state"], tags["addr:street"]]
      .filter(Boolean)
      .join(" ")
      .toLowerCase();
    if (!tokens.every((token) => tokenMatches(haystack, token))) continue;
    const title = tags.name || tags.brand || tags.operator || "Truck stop";
    const subtitle = [tags["addr:city"], tags["addr:state"]].filter(Boolean).join(", ") || "Truck stop";
    hits.push({
      label: [title, subtitle].filter(Boolean).join(", "),
      title,
      subtitle,
      lat: place.lat,
      lon: place.lon,
      kind: "truck_stop",
      category: "amenity",
      importance: 0.4,
      place,
      away: origin ? distanceMeters(origin, place) : 0,
    });
  }
  hits.sort((a, b) => a.away - b.away);
  return hits.slice(0, limit);
}

async function nominatimSearch(text, bbox, signal) {
  const wait = REQUEST_GAP_MS - (Date.now() - lastRequestAt);
  if (wait > 0) await sleep(wait);
  if (signal?.aborted) throw new DOMException("Aborted", "AbortError");
  lastRequestAt = Date.now();

  const url = new URL(NOMINATIM_URL);
  url.searchParams.set("q", text);
  url.searchParams.set("format", "jsonv2");
  url.searchParams.set("limit", "6");
  url.searchParams.set("addressdetails", "1");
  if (bbox) {
    url.searchParams.set("viewbox", `${bbox.west},${bbox.north},${bbox.east},${bbox.south}`);
  }

  const response = await fetch(url, {
    headers: { Accept: "application/json" },
    signal,
  });
  if (response.status === 429) {
    throw new Error("Search is busy. Wait a moment and try again.");
  }
  if (!response.ok) {
    throw new Error("Search failed. Try again in a moment.");
  }
  const results = await response.json();
  if (!Array.isArray(results)) return [];
  return results
    .map((item) => {
      const label = item.display_name || "Unnamed result";
      const split = splitPlaceLabel(label);
      const address = item.address || {};
      const street = [address.house_number, address.road].filter(Boolean).join(" ");
      const city = address.city || address.town || address.village || "";
      return {
        label,
        title: item.name || street || split.title,
        subtitle: [item.name && street ? street : "", city, address.state].filter(Boolean).join(", ") || split.subtitle,
        lat: Number(item.lat),
        lon: Number(item.lon),
        kind: item.type || "",
        category: item.category || item.class || "",
        importance: Number(item.importance) || 0,
      };
    })
    .filter((item) => Number.isFinite(item.lat) && Number.isFinite(item.lon));
}

// Route planning auto-picks one match. Prefer a city or town when
// the driver typed a place name like "Dallas, TX", so a nearby
// school or shop does not become the start of the trip.
export function pickBestPlace(query, results) {
  if (!results.length) return null;
  const needle = String(query || "")
    .split(",")[0]
    .trim()
    .toLowerCase();
  const ranked = [...results].sort((a, b) => scorePlace(needle, b) - scorePlace(needle, a));
  return ranked[0];
}

function scorePlace(needle, result) {
  let score = result.importance || 0;
  const label = String(result.label || "").toLowerCase();
  const title = String(result.title || "").toLowerCase();
  if (needle && (label.startsWith(needle) || title.startsWith(needle))) score += 3;
  if (result.category === "place" || result.category === "boundary") score += 2;
  if (["city", "town", "village", "administrative", "municipality"].includes(result.kind)) {
    score += 2;
  }
  if (result.kind === "house" || result.category === "place") score += 1;
  return score;
}

function photonImportance(props) {
  if (props.type === "house") return 0.8;
  if (props.type === "street") return 0.6;
  if (props.type === "city" || props.osm_value === "city") return 0.9;
  return 0.5;
}

function tokenize(query) {
  return String(query || "")
    .toLowerCase()
    .split(/[^a-z0-9]+/i)
    .filter((token) => token.length >= 2 || /^\d+$/.test(token));
}

function tokenMatches(haystack, token) {
  const escaped = token.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`(?:^|[^a-z0-9])${escaped}`, "i").test(haystack);
}

function distanceMeters(a, b) {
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
