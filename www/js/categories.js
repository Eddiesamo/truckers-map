// Place categories: the layer buttons, the marker colors, and the
// OpenStreetMap tag filters.
//
// To add a category, add one object to CATEGORIES below. Put more
// specific categories above broader ones — the first match wins.
// A Fuel station that also matches Truck Stops is shown only as a
// truck stop. The Layers drawer is built from this list.
//
// Each `queries` list goes from the small/zoomed-out filter to the
// fuller one. The app uses only the fullest filter the current zoom
// allows, because that filter already includes the narrower ones.
//
// Hazard categories (restricted roads, low bridges) are listed here
// too so they get a toggle, but they are drawn as lines and badges
// instead of round place pins. See hazards.js.
//
// These filters were checked against live US data in December 2026:
//   - Dallas: Love's and Pilot are highway=services + hgv=yes
//   - I-40 at Amarillo: Pilot, Love's, TA, Petro are amenity=fuel
//     + hgv=yes; truck lots are amenity=parking + hgv=yes/designated;
//     rest areas are highway=rest_area
//   - fuel:diesel is tagged on some Amarillo stations and missing
//     on most Dallas ones, so zoomed-in Fuel loads every station
//   - Dallas / Amarillo CAT scales are amenity=weighbridge
//   - Speedco and Bosselman show up as shop=truck_repair

import { isLowClearance, isRestrictedRoad } from "./hazards.js";

const TRUCK_STOP_CHAINS = [
  /love'?s/,
  /\bpilot\b/,
  /flying\s*j/,
  /\bpetro\b/,
  /sapp bros/,
  /roady'?s/,
  /\bta\b/,
  /travelcenters of america/,
  /\bambest\b/,
  /\bone9\b/,
  /mr\.?\s*fuel/,
];

// These chains are truck stops only when the map shows truck parking
// or showers. A plain pump is not enough.
const TRUCK_STOP_IF_PARKING = [
  /casey'?s/,
  /kwik\s*trip/,
  /kwik\s*star/,
  /maverik/,
  /quik\s*trip/,
  /racetrac/,
  /circle k/,
  /7-eleven/,
  /\bwawa\b/,
  /\bsheetz\b/,
];

function chainText(tags) {
  return [tags.brand, tags.name, tags.operator]
    .filter(Boolean)
    .join(" ")
    .toLowerCase()
    .replace(/[’`]/g, "'");
}

function isTruckStopChain(tags) {
  const text = chainText(tags);
  return TRUCK_STOP_CHAINS.some((pattern) => pattern.test(text));
}

function welcomesTrucks(tags) {
  return tags.hgv === "yes" || tags.hgv === "designated" || tags.truck === "yes";
}

function hasTruckParking(tags) {
  return Boolean(
    tags["capacity:hgv"] ||
      tags["parking:hgv"] === "yes" ||
      tags.shower === "yes" ||
      tags.showers === "yes"
  );
}

function isTravelStopName(tags) {
  return /truck\s*stop|travel\s*(center|centre|stop|plaza)|truck\s*plaza/.test(chainText(tags));
}

export function isRealTruckStop(tags) {
  if (!tags) return false;
  if (tags.amenity === "truck_stop") return tags.hgv !== "no";
  if (tags.hgv === "no") return false;
  if (isTruckStopChain(tags) && (tags.amenity === "fuel" || tags.highway === "services" || !tags.amenity)) {
    return true;
  }
  if (TRUCK_STOP_IF_PARKING.some((pattern) => pattern.test(chainText(tags)))) {
    return hasTruckParking(tags);
  }
  if (tags.highway === "services" && welcomesTrucks(tags)) return true;
  const fuelish = tags.amenity === "fuel" || tags.highway === "services";
  if (!fuelish) return false;
  if (isTravelStopName(tags) && (welcomesTrucks(tags) || tags["fuel:hgv_diesel"] === "yes" || tags["fuel:diesel"] === "yes")) {
    return true;
  }
  // A diesel pump alone is not a truck stop. Keep stations that also
  // show truck parking, showers, or dedicated truck diesel.
  return welcomesTrucks(tags) && Boolean(tags["capacity:hgv"] || tags.shower === "yes" || tags.showers === "yes" || tags["fuel:hgv_diesel"] === "yes");
}

export const CATEGORIES = [
  {
    id: "truck_stop",
    label: "Truck Stops",
    shortLabel: "Stops",
    group: "places",
    kind: "place",
    defaultOn: true,
    color: "#f0a202",
    ink: "#1a1202",
    glyph: `<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M1.5 7.2h12.2v7.2H1.5V7.2zm13 1.4h3.1L21 12v2.4h-6.5V8.6zM6 19.4a2.15 2.15 0 1 0 0-4.3 2.15 2.15 0 0 0 0 4.3zm10.2 0a2.15 2.15 0 1 0 0-4.3 2.15 2.15 0 0 0 0 4.3z"/></svg>`,
    queries: [
      {
        minZoom: 12,
        filters: [
          'nwr["amenity"="truck_stop"]',
          'nwr["highway"="services"]["hgv"~"^(yes|designated)$"]',
          'nwr["amenity"="fuel"]["hgv"~"^(yes|designated)$"]',
        ],
      },
    ],
    match(tags) {
      return isRealTruckStop(tags);
    },
  },
  {
    id: "weigh_station",
    label: "Weigh Stations",
    shortLabel: "Weigh",
    group: "places",
    kind: "place",
    defaultOn: true,
    color: "#c45c26",
    ink: "#ffffff",
    glyph: "W",
    queries: [
      {
        minZoom: 12,
        filters: [
          'nwr["amenity"="weighbridge"]',
          'nwr["highway"="weigh_station"]',
          'nwr["enforcement"="weight"]',
        ],
      },
    ],
    match(tags) {
      return (
        tags.amenity === "weighbridge" ||
        tags.highway === "weigh_station" ||
        tags.enforcement === "weight"
      );
    },
  },
  {
    id: "rest_area",
    label: "Rest Areas",
    shortLabel: "Rest",
    group: "places",
    kind: "place",
    defaultOn: true,
    color: "#3d8b6e",
    ink: "#ffffff",
    glyph: "R",
    queries: [
      {
        minZoom: 12,
        filters: ['nwr["highway"="rest_area"]', 'nwr["highway"="services"]'],
      },
    ],
    match(tags) {
      if (tags.highway === "rest_area") return tags.hgv !== "no";
      if (tags.highway === "services" && !welcomesTrucks(tags) && !isTruckStopChain(tags)) {
        return true;
      }
      return false;
    },
  },
  {
    id: "truck_repair",
    label: "Truck Repair",
    shortLabel: "Repair",
    group: "places",
    kind: "place",
    defaultOn: true,
    color: "#7c6af2",
    ink: "#ffffff",
    glyph: `<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M21.7 18.3 14 10.6a5.5 5.5 0 0 0-6.9-6.9l3.1 3.1-2.5 2.5-3.1-3.1a5.5 5.5 0 0 0 6.9 6.9l7.7 7.7a1.5 1.5 0 0 0 2.5-1.5z"/></svg>`,
    queries: [
      {
        minZoom: 12,
        filters: [
          'nwr["shop"="truck_repair"]',
          'nwr["amenity"="truck_repair"]',
          'nwr["shop"="car_repair"]["hgv"~"^(yes|designated)$"]',
          'nwr["shop"="car_repair"]["truck"="yes"]',
        ],
      },
    ],
    match(tags) {
      if (tags.shop === "truck_repair" || tags.amenity === "truck_repair") return true;
      if (tags.shop === "car_repair" && (welcomesTrucks(tags) || tags.truck === "yes")) return true;
      return false;
    },
  },
  {
    id: "fuel",
    label: "Fuel",
    shortLabel: "Fuel",
    group: "places",
    kind: "place",
    defaultOn: false,
    color: "#1f6feb",
    ink: "#ffffff",
    glyph: `<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M12 2.2c.3.4 5.2 6.4 5.2 10.2a5.2 5.2 0 0 1-10.4 0C6.8 8.6 11.7 2.6 12 2.2z"/></svg>`,
    queries: [
      {
        minZoom: 12,
        filters: [
          'nwr["amenity"="fuel"]["fuel:hgv_diesel"="yes"]',
          'nwr["amenity"="fuel"]["hgv"~"^(yes|designated)$"]',
        ],
      },
    ],
    match(tags) {
      if (tags.amenity !== "fuel") return false;
      return tags["fuel:hgv_diesel"] === "yes" || tags.hgv === "yes" || tags.hgv === "designated";
    },
  },
  {
    id: "parking",
    label: "Truck Parking",
    shortLabel: "Park",
    group: "places",
    kind: "place",
    defaultOn: true,
    color: "#1e9d57",
    ink: "#ffffff",
    glyph: "P",
    queries: [
      {
        minZoom: 12,
        filters: [
          'nwr["amenity"="parking"]["hgv"~"^(yes|designated)$"]',
          'nwr["amenity"="parking"]["capacity:hgv"]',
        ],
      },
    ],
    match(tags) {
      if (tags.hgv === "no") return false;
      if (tags.amenity !== "parking") return false;
      return tags.hgv === "yes" || tags.hgv === "designated" || Boolean(tags["capacity:hgv"]);
    },
  },
  {
    id: "restricted_road",
    label: "Truck-Restricted Roads",
    shortLabel: "No trucks",
    group: "hazards",
    kind: "hazard",
    defaultOn: true,
    color: "#ef4444",
    ink: "#ffffff",
    glyph: "!",
    queries: [
      {
        minZoom: 13,
        geom: true,
        filters: ['way["highway"]["hgv"="no"]', 'way["highway"]["maxweight"]'],
      },
    ],
    match(tags) {
      return isRestrictedRoad(tags);
    },
  },
  {
    id: "low_clearance",
    label: "Low Clearance",
    shortLabel: "Height",
    group: "hazards",
    kind: "hazard",
    defaultOn: true,
    color: "#f59e0b",
    ink: "#1a1202",
    glyph: "↕",
    queries: [
      {
        minZoom: 14,
        geom: true,
        filters: ['nwr["maxheight"]'],
      },
    ],
    match(tags) {
      return isLowClearance(tags);
    },
  },
];

export function categoryById(id) {
  return CATEGORIES.find((category) => category.id === id) || null;
}

export function placeCategories() {
  return CATEGORIES.filter((category) => category.kind === "place");
}

export function hazardCategories() {
  return CATEGORIES.filter((category) => category.kind === "hazard");
}

// First matching PLACE category wins. Hazard overlays are separate:
// one road can be both truck-restricted and low-clearance.
export function categoryFor(tags) {
  if (!tags) return null;
  if (tags.access === "private" || tags.access === "no") return null;
  if (tags.disused === "yes" || tags.abandoned === "yes") return null;
  for (const category of placeCategories()) {
    if (category.match(tags)) return category.id;
  }
  return null;
}

export function hazardIdsFor(tags) {
  if (!tags) return [];
  return hazardCategories()
    .filter((category) => category.match(tags))
    .map((category) => category.id);
}

export function filtersForZoom(zoom, { hazards = false } = {}) {
  const filters = [];
  for (const category of CATEGORIES) {
    if (Boolean(hazards) !== (category.kind === "hazard")) continue;
    const applicable = category.queries.filter((query) => zoom >= query.minZoom);
    if (applicable.length === 0) continue;
    const fullest = applicable[applicable.length - 1];
    filters.push(...fullest.filters);
  }
  return filters;
}

export function hazardMinZoom() {
  return Math.min(...hazardCategories().flatMap((category) => category.queries.map((query) => query.minZoom)));
}
