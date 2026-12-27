// Place categories: the layer buttons, the marker colors, and the
// OpenStreetMap tag filters.
//
// To add a category, add one object to CATEGORIES below. Put more
// specific categories above broader ones — the first match wins.
// A Fuel station that also matches Truck Stops is shown only as a
// truck stop. The layer button appears on its own; you do not have
// to edit index.html.
//
// Each `queries` list goes from the small/zoomed-out filter to the
// fuller one. The app uses only the fullest filter the current zoom
// allows, because that filter already includes the narrower ones.
//
// These filters were checked against live US data in December 2026:
//   - Dallas: Love's and Pilot are highway=services + hgv=yes
//   - I-40 at Amarillo: Pilot, Love's, TA, Petro are amenity=fuel
//     + hgv=yes; truck lots are amenity=parking + hgv=yes/designated;
//     rest areas are highway=rest_area
//   - fuel:diesel is tagged on some Amarillo stations and missing
//     on most Dallas ones, so zoomed-in Fuel loads every station

const TRUCK_STOP_CHAINS = [
  /love'?s/,
  /\bpilot\b/,
  /flying j/,
  /\bpetro\b/,
  /sapp bros/,
  /roady'?s/,
  /\bta\b/,
  /travelcenters of america/,
];

function chainText(tags) {
  return [tags.brand, tags.name, tags.operator].filter(Boolean).join(" ").toLowerCase();
}

function isTruckStopChain(tags) {
  const text = chainText(tags);
  return TRUCK_STOP_CHAINS.some((pattern) => pattern.test(text));
}

function welcomesTrucks(tags) {
  return tags.hgv === "yes" || tags.hgv === "designated" || tags.truck === "yes";
}

export const CATEGORIES = [
  {
    id: "truck_stop",
    label: "Truck Stops",
    color: "#f0a202",
    ink: "#1a1202",
    // A small truck, drawn as one filled shape.
    glyph: `<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M1.5 7.2h12.2v7.2H1.5V7.2zm13 1.4h3.1L21 12v2.4h-6.5V8.6zM6 19.4a2.15 2.15 0 1 0 0-4.3 2.15 2.15 0 0 0 0 4.3zm10.2 0a2.15 2.15 0 1 0 0-4.3 2.15 2.15 0 0 0 0 4.3z"/></svg>`,
    queries: [
      {
        minZoom: 12,
        filters: [
          'nwr["amenity"="fuel"]["hgv"~"^(yes|designated)$"]',
          'nwr["amenity"="truck_stop"]',
          'nwr["highway"="services"]["hgv"~"^(yes|designated)$"]',
        ],
      },
    ],
    match(tags) {
      if (tags.amenity === "truck_stop") return true;
      if (tags.highway === "services" && welcomesTrucks(tags)) return true;
      const isFuelOrServices = tags.amenity === "fuel" || tags.highway === "services";
      if (isFuelOrServices && isTruckStopChain(tags)) return true;
      if (tags.amenity === "fuel" && welcomesTrucks(tags)) return true;
      return false;
    },
  },
  {
    id: "fuel",
    label: "Fuel",
    color: "#1f6feb",
    ink: "#ffffff",
    glyph: `<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M12 2.2c.3.4 5.2 6.4 5.2 10.2a5.2 5.2 0 0 1-10.4 0C6.8 8.6 11.7 2.6 12 2.2z"/></svg>`,
    queries: [
      {
        minZoom: 12,
        filters: [
          'nwr["amenity"="fuel"]["fuel:diesel"="yes"]',
          'nwr["amenity"="fuel"]["fuel:hgv_diesel"="yes"]',
        ],
      },
      {
        // Zoomed in, also load stations that never got a diesel tag.
        minZoom: 13,
        filters: ['nwr["amenity"="fuel"]'],
      },
    ],
    match(tags) {
      return tags.amenity === "fuel";
    },
  },
  {
    id: "parking",
    label: "Parking",
    color: "#1e9d57",
    ink: "#ffffff",
    glyph: "P",
    queries: [
      {
        minZoom: 12,
        filters: [
          'nwr["amenity"="parking"]["hgv"~"^(yes|designated)$"]',
          'nwr["amenity"="parking"]["capacity:hgv"]',
          'nwr["highway"="rest_area"]',
        ],
      },
    ],
    match(tags) {
      if (tags.hgv === "no") return false;
      if (tags.highway === "rest_area") return true;
      if (tags.amenity !== "parking") return false;
      return tags.hgv === "yes" || tags.hgv === "designated" || Boolean(tags["capacity:hgv"]);
    },
  },
];

export function categoryById(id) {
  return CATEGORIES.find((category) => category.id === id) || null;
}

// First matching category wins. See the note at the top of this file.
export function categoryFor(tags) {
  if (!tags) return null;
  if (tags.access === "private" || tags.access === "no") return null;
  if (tags.disused === "yes" || tags.abandoned === "yes") return null;
  for (const category of CATEGORIES) {
    if (category.match(tags)) return category.id;
  }
  return null;
}

export function filtersForZoom(zoom) {
  const filters = [];
  for (const category of CATEGORIES) {
    const applicable = category.queries.filter((query) => zoom >= query.minZoom);
    if (applicable.length === 0) continue;
    const fullest = applicable[applicable.length - 1];
    filters.push(...fullest.filters);
  }
  return filters;
}
