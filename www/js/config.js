// Knobs you are likely to tweak: the starting map, how far out
// the app is willing to ask for data, and which free servers it calls.
// Place categories live in categories.js, not here.

// South Dallas, between the Pilot on Lancaster Road and the Love's
// on I-20. Zoom 13 is close enough to load places and wide enough
// for a phone to show a highway corridor.
export const DEFAULT_VIEW = {
  lat: 32.645,
  lng: -96.81,
  zoom: 13,
};

// Farther out than this, one screen covers too much ground and the
// free Overpass server tends to time out.
export const MIN_ZOOM = 12;

// At this zoom and closer, Fuel includes every gas station.
// Farther out, Fuel only includes stations explicitly tagged diesel.
export const ALL_FUEL_ZOOM = 13;

// A very wide monitor can still cover most of a city at zoom 13.
// Past this span (in degrees) we use the lighter truck query.
export const MAX_SPAN_FOR_ALL_FUEL = 0.45;

// Hard stop. Wider than this, the app asks you to zoom in.
export const MAX_SPAN = 0.9;

// Wait until the map has stopped moving before calling Overpass.
export const DEBOUNCE_MS = 700;

// Reuse a downloaded area while the driver pans around inside it.
export const CACHE_MS = 30 * 60 * 1000;

// Public Overpass and Nominatim both ask for about one request
// per second. This gap is the courtesy delay.
export const REQUEST_GAP_MS = 1100;

// If the heavy "every fuel station" query fails, wait this long
// before trying it again and show truck stops in the meantime.
export const HEAVY_QUERY_BACKOFF_MS = 45 * 1000;

// North America Overpass server (free, no key, allows apps).
// It answered Dallas and I-40 in a few seconds. The map data there
// is refreshed about once a night, so a brand-new OpenStreetMap
// edit may not show up until the next day.
//
// The big public server at overpass-api.de asks apps not to use it
// and was refusing traffic while this was built, so it is only a
// spare. Other regions on the same host, if you leave North America:
//   Europe:          https://ovp.dresel.systems/api/interpreter
//   Central America: https://ovp.dresel.systems/api-ca/interpreter
export const OVERPASS_ENDPOINTS = [
  "https://ovp.dresel.systems/api-na/interpreter",
  "https://overpass-api.de/api/interpreter",
];

export const NOMINATIM_URL = "https://nominatim.openstreetmap.org/search";

export const TILE_URL = "https://tile.openstreetmap.org/{z}/{x}/{y}.png";

export const TILE_ATTRIBUTION =
  '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>';

// How close two dots of the same kind must be before we treat
// them as one place. Truck stops are often mapped twice: a big
// services area plus a fuel node in the middle of it.
export const DEDUPE_METERS = {
  truck_stop: 120,
  fuel: 45,
  parking: 50,
};
