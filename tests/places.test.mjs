import assert from "node:assert/strict";
import test from "node:test";

import { categoryFor, filtersForZoom } from "../www/js/categories.js";
import { areaIsTooWide, buildQuery, placesFromPayload, queryMode } from "../www/js/overpass.js";
import { dedupePlaces, elementToPlace, formatPlace, metersBetween } from "../www/js/places.js";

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

test("a fuel node with hgv=yes is a truck stop, hgv=no stays fuel", () => {
  assert.equal(categoryFor(unnamedTruckFuel.tags), "truck_stop");
  assert.equal(categoryFor(carPumps.tags), "fuel");
});

test("a known chain is a truck stop even without an hgv tag", () => {
  assert.equal(
    categoryFor({ amenity: "fuel", brand: "Love's", name: "Love's Travel Stop" }),
    "truck_stop"
  );
});

test("ordinary stations are fuel, not truck stops", () => {
  assert.equal(categoryFor({ amenity: "fuel", brand: "QuikTrip" }), "fuel");
  assert.equal(categoryFor({ amenity: "fuel", brand: "Shell", "fuel:diesel": "yes" }), "fuel");
});

test("private or closed places are skipped", () => {
  assert.equal(categoryFor({ amenity: "fuel", access: "private" }), null);
  assert.equal(categoryFor({ amenity: "fuel", disused: "yes" }), null);
});

test("I-40 truck lots and rest areas count as parking", () => {
  assert.equal(categoryFor({ amenity: "parking", hgv: "yes" }), "parking");
  assert.equal(categoryFor({ amenity: "parking", hgv: "designated" }), "parking");
  assert.equal(categoryFor({ amenity: "parking", "capacity:hgv": "18" }), "parking");
  assert.equal(
    categoryFor({ highway: "rest_area", name: "Parking Area I-40 Westbound", hgv: "yes" }),
    "parking"
  );
  assert.equal(categoryFor({ highway: "rest_area", name: "Safety Rest Area" }), "parking");
  assert.equal(categoryFor({ highway: "rest_area", hgv: "no" }), null);
});

test("the unnamed pump beside Pilot merges into the named truck stop", () => {
  const places = placesFromPayload({ elements: [unnamedTruckFuel, pilotServices, carPumps] });
  const stops = places.filter((place) => place.category === "truck_stop");
  const fuel = places.filter((place) => place.category === "fuel");
  assert.equal(stops.length, 1);
  assert.equal(stops[0].tags.name, "Pilot Travel Center");
  assert.equal(stops[0].tags.phone, "+1 972-228-2467");
  assert.equal(fuel.length, 1);
  assert.equal(fuel[0].tags.brand, "Shell");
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
  assert.equal(card.kicker, "Fuel");
  assert.ok(card.facts.includes("Diesel"));
  assert.ok(card.facts.includes("Showers"));
  assert.ok(card.facts.includes("Open 24/7"));
  assert.ok(card.facts.includes("12 truck spaces"));
  assert.equal(card.googleUrl, "https://www.google.com/maps/dir/?api=1&destination=35.207600,-101.814200");
  assert.equal(card.appleUrl, "https://maps.apple.com/?daddr=35.207600,-101.814200&dirflg=d");
  assert.equal(card.website, "https://example.com/station");
  assert.equal(card.osmUrl, "https://www.openstreetmap.org/node/9");
});

test("a javascript: website tag is not turned into a link", () => {
  const place = elementToPlace({
    type: "node",
    id: 3,
    lat: 32.6,
    lon: -96.8,
    tags: { amenity: "fuel", name: "<script>", website: "javascript:alert(1)" },
  });
  const card = formatPlace(place);
  assert.equal(card.title, "<script>");
  assert.equal(card.website, "");
});

test("zoomed-out queries skip the full fuel list", () => {
  const bbox = { south: 32.6, west: -96.9, north: 32.7, east: -96.7 };
  const trucks = buildQuery(bbox, "trucks");
  const all = buildQuery(bbox, "all");
  assert.match(trucks, /fuel:diesel/);
  assert.match(trucks, /highway"="rest_area/);
  assert.doesNotMatch(trucks, /nwr\["amenity"="fuel"\]\(/);
  assert.match(all, /nwr\["amenity"="fuel"\]\(/);
  assert.match(all, /\(32\.60000,-96\.90000,32\.70000,-96\.70000\)/);
});

test("zoom and span decide whether to ask for data", () => {
  const small = { south: 32.6, west: -96.9, north: 32.7, east: -96.75 };
  const huge = { south: 32.0, west: -98.0, north: 33.2, east: -96.2 };
  assert.equal(areaIsTooWide(11, small), true);
  assert.equal(areaIsTooWide(13, small), false);
  assert.equal(areaIsTooWide(13, huge), true);
  assert.equal(queryMode(12, small), "trucks");
  assert.equal(queryMode(13, small), "all");
  assert.equal(queryMode(14, huge), "trucks");
});

test("every category has a filter at the minimum zoom", () => {
  const filters = filtersForZoom(12);
  assert.ok(filters.some((line) => line.includes("rest_area")));
  assert.ok(filters.some((line) => line.includes("hgv")));
  assert.ok(filters.some((line) => line.includes("fuel:diesel")));
});
