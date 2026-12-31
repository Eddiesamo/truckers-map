import assert from "node:assert/strict";
import test from "node:test";

import { CATEGORIES, categoryFor, filtersForZoom, hazardIdsFor } from "../www/js/categories.js";
import {
  areaIsTooWide,
  buildHazardQuery,
  buildQuery,
  hazardsFromPayload,
  placesFromPayload,
  queryMode,
} from "../www/js/overpass.js";
import { dedupePlaces, elementToHazards, elementToPlace, formatPlace, metersBetween, nearestTruckStops, nearbyStopBits, placesAlongRoute } from "../www/js/places.js";
import {
  formatClearance,
  isLowClearance,
  isRestrictedRoad,
  parseMaxheight,
  parseMaxweightTons,
} from "../www/js/hazards.js";

// Tag shapes below were returned by Overpass for Dallas and I-40
// in December 2026. The tests lock that reading of the tags; they
// do not call the network.

const pilotServices = {
  type: "way",
  id: 292983026,
  center: { lat: 32.6415612, lon: -96.7804661 },
  tags: {
    name: "Pilot Travel Center",
    brand: "Pilot",
    highway: "services",
    hgv: "yes",
    phone: "+1 972-228-2467",
    website: "https://locations.pilotflyingj.com/us/tx/dallas/8787-s-lancaster-rd",
  },
};

const unnamedTruckFuel = {
  type: "node",
  id: 12201430396,
  lat: 32.6420287,
  lon: -96.780737,
  tags: { amenity: "fuel", hgv: "yes" },
};

const carPumps = {
  type: "node",
  id: 12201430397,
  lat: 32.6422975,
  lon: -96.7799109,
  tags: { amenity: "fuel", hgv: "no", brand: "Shell" },
};

test("Dallas Pilot services area is a truck stop", () => {
  assert.equal(categoryFor(pilotServices.tags), "truck_stop");
});

test("a diesel pump alone is not a truck stop, and a car station is not fuel", () => {
  assert.equal(categoryFor(unnamedTruckFuel.tags), "fuel");
  assert.equal(categoryFor(carPumps.tags), null);
});

test("a known chain is a truck stop even without an hgv tag", () => {
  assert.equal(
    categoryFor({ amenity: "fuel", brand: "Love's", name: "Love's Travel Stop" }),
    "truck_stop"
  );
});

test("ordinary stations are left off the truck map", () => {
  assert.equal(categoryFor({ amenity: "fuel", brand: "QuikTrip" }), null);
  assert.equal(categoryFor({ amenity: "fuel", brand: "Shell", "fuel:diesel": "yes" }), null);
  assert.equal(categoryFor({ amenity: "fuel", brand: "Casey's" }), null);
  assert.equal(
    categoryFor({ amenity: "fuel", brand: "Casey's", "capacity:hgv": "8", shower: "yes" }),
    "truck_stop"
  );
  assert.equal(categoryFor({ highway: "services", brand: "QuikTrip", hgv: "yes" }), null);
});

test("private or closed places are skipped", () => {
  assert.equal(categoryFor({ amenity: "fuel", access: "private" }), null);
  assert.equal(categoryFor({ amenity: "fuel", disused: "yes" }), null);
});

test("I-40 truck lots count as parking and rest areas have their own layer", () => {
  assert.equal(categoryFor({ amenity: "parking", hgv: "yes" }), "parking");
  assert.equal(categoryFor({ amenity: "parking", hgv: "designated" }), "parking");
  assert.equal(categoryFor({ amenity: "parking", "capacity:hgv": "18" }), "parking");
  assert.equal(
    categoryFor({ highway: "rest_area", name: "Parking Area I-40 Westbound", hgv: "yes" }),
    "rest_area"
  );
  assert.equal(categoryFor({ highway: "rest_area", name: "Safety Rest Area" }), "rest_area");
  assert.equal(categoryFor({ highway: "rest_area", hgv: "no" }), null);
});

test("weigh stations, rest plazas, and truck repair shops classify from OSM tags", () => {
  assert.equal(categoryFor({ amenity: "weighbridge", name: "CAT Scale" }), "weigh_station");
  assert.equal(categoryFor({ highway: "weigh_station", name: "I-35 Scale" }), "weigh_station");
  assert.equal(categoryFor({ enforcement: "weight" }), "weigh_station");
  assert.equal(categoryFor({ highway: "services", name: "Travel plaza" }), "rest_area");
  assert.equal(categoryFor({ shop: "truck_repair", name: "Speedco" }), "truck_repair");
  assert.equal(categoryFor({ shop: "car_repair", hgv: "yes" }), "truck_repair");
  assert.equal(categoryFor({ shop: "car_repair", name: "Joe's Garage" }), null);
});

test("maxheight parsing reads feet-inches and meters", () => {
  assert.equal(parseMaxheight("13'6\"").meters.toFixed(2), "4.11");
  assert.equal(parseMaxheight("4.1").meters, 4.1);
  assert.equal(parseMaxheight("4.1 m").meters, 4.1);
  assert.equal(parseMaxheight("default"), null);
  assert.match(formatClearance(parseMaxheight("13'6\"")), /13'6"/);
  assert.match(formatClearance(parseMaxheight("4.1")), /4\.1m/);
  assert.equal(isLowClearance({ highway: "secondary", maxheight: "13'6\"" }), true);
  assert.equal(isLowClearance({ highway: "motorway", maxheight: "16'6\"" }), false);
  assert.equal(isLowClearance({ highway: "residential", maxheight: "default" }), false);
});

test("truck-restricted roads match hgv=no and low maxweight", () => {
  assert.equal(parseMaxweightTons("10"), 10);
  assert.equal(parseMaxweightTons("80000 lbs") > 36, true);
  assert.equal(isRestrictedRoad({ highway: "tertiary", hgv: "no" }), true);
  assert.equal(isRestrictedRoad({ highway: "residential", maxweight: "5" }), true);
  assert.equal(isRestrictedRoad({ highway: "primary", maxweight: "40" }), false);
  assert.equal(isRestrictedRoad({ highway: "footway", hgv: "no" }), false);
  assert.deepEqual(hazardIdsFor({ highway: "secondary", hgv: "no", maxheight: "12'6\"" }), [
    "restricted_road",
    "low_clearance",
  ]);
});

test("hazard cards warn instead of offering Navigate here", () => {
  const hazards = elementToHazards({
    type: "way",
    id: 44,
    geometry: [
      { lat: 32.64, lon: -96.81 },
      { lat: 32.641, lon: -96.809 },
    ],
    tags: { highway: "secondary", name: "Low Bridge Road", maxheight: "13'6\"", hgv: "no" },
  });
  assert.equal(hazards.length, 2);
  const clearance = hazards.find((item) => item.category === "low_clearance");
  const card = formatPlace(clearance);
  assert.equal(card.canNavigate, false);
  assert.match(card.warning, /13'6"/);
  assert.equal(card.kicker, "Low Clearance");
});

test("the unnamed pump beside Pilot merges into the named truck stop", () => {
  const places = placesFromPayload({ elements: [unnamedTruckFuel, pilotServices, carPumps] });
  const stops = places.filter((place) => place.category === "truck_stop");
  const fuel = places.filter((place) => place.category === "fuel");
  assert.equal(stops.length, 1);
  assert.equal(stops[0].tags.name, "Pilot Travel Center");
  assert.equal(stops[0].tags.phone, "+1 972-228-2467");
  assert.equal(fuel.length, 1);
  assert.equal(fuel[0].tags.hgv, "yes");
});

test("the same Pilot mapped under two names becomes one stop", () => {
  const lot = elementToPlace({
    type: "way",
    id: 21,
    center: { lat: 41.5, lon: -93.6 },
    tags: { name: "Pilot Travel Center", brand: "Pilot", amenity: "fuel", hgv: "yes" },
  });
  const desk = elementToPlace({
    type: "node",
    id: 22,
    lat: 41.5002,
    lon: -93.6002,
    tags: { name: "Pilot", brand: "Pilot", amenity: "fuel", hgv: "yes" },
  });
  assert.equal(dedupePlaces([lot, desk]).length, 1);
});

test("Love's and TA a few hundred meters apart stay separate", () => {
  const loves = elementToPlace({
    type: "way",
    id: 1,
    center: { lat: 35.1915987, lon: -101.7608443 },
    tags: { name: "Love's", brand: "Love's", amenity: "fuel", hgv: "yes" },
  });
  const ta = elementToPlace({
    type: "way",
    id: 2,
    center: { lat: 35.1910507, lon: -101.7582608 },
    tags: { name: "TA", brand: "TA", amenity: "fuel", hgv: "yes" },
  });
  assert.ok(metersBetween(loves, ta) > 120);
  assert.equal(dedupePlaces([loves, ta]).length, 2);
});

test("the place card shows tagged facts and direction links", () => {
  const place = elementToPlace({
    type: "node",
    id: 9,
    lat: 35.2076,
    lon: -101.8142,
    tags: {
      name: "Toot'n Totum",
      amenity: "fuel",
      hgv: "yes",
      "fuel:diesel": "yes",
      opening_hours: "24/7",
      shower: "yes",
      "capacity:hgv": "12",
      phone: "+1 806-555-0100",
      website: "https://example.com/station",
    },
  });
  const card = formatPlace(place);
  assert.equal(card.title, "Toot'n Totum");
  assert.equal(card.kicker, "Truck Stops");
  assert.ok(card.facts.includes("Diesel"));
  assert.ok(card.facts.includes("Showers"));
  assert.ok(card.facts.includes("Open 24/7"));
  assert.ok(card.facts.includes("12 truck spaces"));
  assert.ok(card.amenities.some((item) => item.label === "12 truck spaces" && item.on));
  assert.ok(card.amenities.some((item) => item.label === "Showers" && item.on));
  assert.equal(card.website, "https://example.com/station");
  assert.equal(card.googleUrl, undefined);
  assert.equal(card.appleUrl, undefined);
});

test("an unnamed truck stop gets a clear card and nearby stops sort by distance", () => {
  const unnamed = elementToPlace({
    type: "node",
    id: 77,
    lat: 41.88,
    lon: -87.63,
    tags: { highway: "services", hgv: "yes" },
  });
  const card = formatPlace(unnamed);
  assert.equal(card.title, "Truck stop");
  assert.ok(card.amenities.some((item) => item.label === "Showers unknown" && !item.on));
  assert.deepEqual(
    nearbyStopBits({ distance: "8.2 mi", diesel: "Diesel $4.50 avg", parking: "", showers: "" }),
    ["8.2 mi", "Diesel $4.50 avg"]
  );
  const near = nearestTruckStops(
    [
      { category: "truck_stop", lat: 41.95, lon: -87.7, tags: { name: "Far" } },
      { category: "truck_stop", lat: 41.89, lon: -87.64, tags: { name: "Near" } },
    ],
    { lat: 41.88, lon: -87.63 }
  );
  assert.equal(near[0].place.tags.name, "Near");
});

test("a javascript: website tag is not turned into a link", () => {
  const place = elementToPlace({
    type: "node",
    id: 3,
    lat: 32.6,
    lon: -96.8,
    tags: { amenity: "fuel", hgv: "yes", name: "<script>", website: "javascript:alert(1)" },
  });
  const card = formatPlace(place);
  assert.equal(card.title, "<script>");
  assert.equal(card.website, "");
});

test("zoomed-out queries skip the full fuel list", () => {
  const bbox = { south: 32.6, west: -96.9, north: 32.7, east: -96.7 };
  const trucks = buildQuery(bbox, "trucks");
  const all = buildQuery(bbox, "all");
  assert.match(trucks, /fuel:hgv_diesel/);
  assert.match(trucks, /highway"="rest_area/);
  assert.match(trucks, /amenity"="weighbridge/);
  assert.match(trucks, /shop"="truck_repair/);
  assert.doesNotMatch(trucks, /nwr\["amenity"="fuel"\]\(/);
  assert.doesNotMatch(trucks, /maxheight/);
  assert.doesNotMatch(all, /nwr\["amenity"="fuel"\]\(/);
  assert.match(all, /\(32\.60000,-96\.90000,32\.70000,-96\.70000\)/);
  const hazards = buildHazardQuery(bbox, 14);
  assert.match(hazards, /hgv"="no"/);
  assert.match(hazards, /maxweight/);
  assert.match(hazards, /maxheight/);
  assert.match(hazards, /motorway_junction/);
  assert.match(hazards, /out geom tags/);
});

test("zoom and span decide whether to ask for data", () => {
  const small = { south: 32.6, west: -96.9, north: 32.7, east: -96.75 };
  const huge = { south: 32.0, west: -98.0, north: 33.2, east: -96.2 };
  assert.equal(areaIsTooWide(11, small), true);
  assert.equal(areaIsTooWide(13, small), false);
  assert.equal(areaIsTooWide(13, huge), true);
  assert.equal(queryMode(12, small), "trucks");
  assert.equal(queryMode(13, small), "trucks");
  assert.equal(queryMode(14, small), "trucks");
  assert.equal(queryMode(14, huge), "trucks");
});

test("places along a route keep nearby truck stops and drop far ones", () => {
  const route = [
    { lat: 32.64, lon: -96.82 },
    { lat: 32.65, lon: -96.81 },
    { lat: 32.66, lon: -96.8 },
  ];
  const hits = placesAlongRoute(
    [
      { id: "near", category: "truck_stop", lat: 32.6504, lon: -96.8102, tags: { name: "Pilot" } },
      { id: "far", category: "parking", lat: 32.8, lon: -96.5, tags: { name: "Far lot" } },
      { id: "repair", category: "repair", lat: 32.6501, lon: -96.81, tags: { name: "Shop" } },
    ],
    route
  );
  assert.equal(hits.length, 1);
  assert.equal(hits[0].place.id, "near");
  assert.ok(hits[0].meters < 200);
});

test("every place category has a filter at the minimum zoom", () => {
  const filters = filtersForZoom(12);
  assert.ok(filters.some((line) => line.includes("rest_area")));
  assert.ok(filters.some((line) => line.includes("hgv")));
  assert.ok(filters.some((line) => line.includes("fuel:hgv_diesel")));
  assert.ok(filters.some((line) => line.includes("weighbridge")));
  assert.equal(CATEGORIES.length, 8);
});

test("hazard overlays wait until the map is closer", () => {
  assert.equal(filtersForZoom(12, { hazards: true }).length, 0);
  assert.ok(filtersForZoom(13, { hazards: true }).some((line) => line.includes("hgv")));
  assert.ok(filtersForZoom(14, { hazards: true }).some((line) => line.includes("maxheight")));
});

test("the same low bridge tagged twice becomes one height badge", () => {
  const parsed = hazardsFromPayload({
    elements: [
      {
        type: "way",
        id: 11,
        tags: { highway: "primary", maxheight: "3.9" },
        geometry: [
          { lat: 41.01, lon: -93.27 },
          { lat: 41.0102, lon: -93.27 },
        ],
      },
      {
        type: "way",
        id: 12,
        tags: { highway: "primary", maxheight: "3.9" },
        geometry: [
          { lat: 41.0101, lon: -93.2701 },
          { lat: 41.0103, lon: -93.2701 },
        ],
      },
    ],
  });
  assert.equal(parsed.hazards.filter((item) => item.category === "low_clearance").length, 1);
});

test("hazard payload keeps exit refs and restriction geometry", () => {
  const parsed = hazardsFromPayload({
    elements: [
      {
        type: "node",
        id: 1,
        lat: 32.66,
        lon: -96.82,
        tags: { highway: "motorway_junction", ref: "418A" },
      },
      {
        type: "way",
        id: 2,
        geometry: [
          { lat: 32.64, lon: -96.81 },
          { lat: 32.65, lon: -96.8 },
        ],
        tags: { highway: "tertiary", hgv: "no", name: "Wagon Wheels Trail" },
      },
    ],
  });
  assert.equal(parsed.exits.length, 1);
  assert.equal(parsed.exits[0].tags.ref, "418A");
  assert.equal(parsed.hazards.length, 1);
  assert.equal(parsed.hazards[0].geometry.length, 2);
});
