// Knobs you are likely to tweak: the starting map, how far out
// the app is willing to ask for data, and which free servers it calls.
// Place categories live in categories.js, not here.

// The map opens on the driver's location. Until that fix arrives,
// show the whole United States instead of one city.
export const DEFAULT_VIEW = {
  lat: 39.5,
  lng: -98.35,
  zoom: 4,
};

// Farther out than this, one screen covers too much ground and the
// free Overpass server tends to time out. Saved truck stops can
// still show farther out, because that list is already on the phone.
export const MIN_ZOOM = 12;
export const STOP_MIN_ZOOM = 6;

// Fuel stays limited to truck diesel. Ordinary car stations are not loaded.
export const ALL_FUEL_ZOOM = 14;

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

// Search-as-you-type for addresses. Photon is built for this;
// Nominatim's public server asks apps not to autocomplete.
export const PHOTON_URL = "https://photon.komoot.io/api/";

// Driving directions. This public OSRM server is free and needs no
// API key. It returns a STANDARD CAR route: it does not know about
// low bridges, weight limits, hazmat, or designated truck routes.
//
// To plug in truck routing later, keep the same fetchRoute() shape
// in routing.js and change the knobs below (or swap the provider
// inside routing.js). The map, turn list, and live navigation only
// read that shape — they do not care which server built the line.
//
//   OSRM_URL          the routing server
//   ROUTING_PROFILE   "driving" today; a truck server might use
//                     "truck" or "hgv"
//   ROUTING_PROVIDER  a short name stored on the route object
export const ROUTING_PROVIDER = "osrm";
export const OSRM_URL = "https://router.project-osrm.org";
export const ROUTING_PROFILE = "driving";

// Public Valhalla demo, no API key. Truck costing uses the saved
// height, width, length, weight, axle load, and hazmat setting.
export const VALHALLA_URL = "https://valhalla1.openstreetmap.de/route";

export const TRUCK_ROUTE_DISCLAIMER =
  "Truck route using your height, weight, length, width, and hazmat settings. Still obey posted signs.";

// Shown when the truck router is unavailable and the app falls
// back to a standard car route.
export const ROUTE_DISCLAIMER =
  "Standard car route — the truck routing server was unavailable. Check low bridges and weight limits yourself.";

// How far off the drawn line (meters) before a GPS fix counts as
// off-route. About 260 feet: wide enough for a highway GPS wobble,
// tight enough to notice a missed exit.
export const OFF_ROUTE_METERS = 80;

// Recalculate only after this many off-route fixes in a row, so one
// bad GPS jump does not throw the route away.
export const OFF_ROUTE_HITS = 3;

// Do not ask the routing server more often than this while the
// driver is off-route.
export const REROUTE_COOLDOWN_MS = 8000;

// Live navigation follows the truck at this close zoom.
export const NAV_FOLLOW_ZOOM = 16;

// Demo mode walks the route this many times faster than the
// estimated drive, so a long trip can be tried at a desk.
export const SIMULATE_SPEEDUP = 12;

// How often the simulator drops a fake GPS point.
export const SIMULATE_TICK_MS = 250;

// Free vector map style, no API key. map-style.js recolors this
// Liberty style into a light, simple driving map. If it fails, map.js
// falls back to the OpenStreetMap picture tiles below.
export const MAPLIBRE_STYLE_URL = "https://tiles.openfreemap.org/styles/liberty";

// Hazard overlays (restricted roads, low bridges, exit numbers)
// wait until the map is this close. Zoom 13 is a highway exit.
export const HAZARD_MIN_ZOOM = 13;

// Hazard queries ask for road geometry, so keep the box smaller
// than the place query.
export const HAZARD_MAX_SPAN = 0.35;

// 3D driving camera: tilted forward, close on the truck, looking
// ahead down the road. Pitch is high enough to feel like a cab view
// without flattening the map into a horizon line.
export const NAV_POV_PITCH = 67;
export const NAV_POV_ZOOM = 17.4;

export const TILE_URL = "https://tile.openstreetmap.org/{z}/{x}/{y}.png";

export const TILE_ATTRIBUTION =
  '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>';

// Free satellite pictures, no API key. Esri asks apps to show this credit.
export const SATELLITE_URL =
  "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}";

export const SATELLITE_ATTRIBUTION =
  "Imagery &copy; Esri, Maxar, Earthstar Geographics, and the GIS User Community";

// Hybrid labels so satellite stays readable while driving, the way
// Hammer and Trucker Path keep road names on their imagery.
export const SATELLITE_ROADS_URL =
  "https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Transportation/MapServer/tile/{z}/{y}/{x}";

export const SATELLITE_PLACES_URL =
  "https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}";

// How close two dots of the same kind must be before we treat
// them as one place. Truck stops are often mapped twice: a big
// services area plus a fuel node in the middle of it.
export const DEDUPE_METERS = {
  truck_stop: 120,
  fuel: 45,
  parking: 50,
  weigh_station: 40,
  rest_area: 80,
  truck_repair: 50,
};
