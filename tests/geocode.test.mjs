import assert from "node:assert/strict";
import test from "node:test";

import {
  formatPhotonFeature,
  localStopSuggestions,
  mergeSuggestions,
  pickBestPlace,
  rankSuggestions,
  refineSuggestions,
  splitPlaceLabel,
} from "../www/js/geocode.js";

test("Photon house results become a short title and city line", () => {
  const place = formatPhotonFeature({
    properties: {
      housenumber: "1600",
      street: "Pennsylvania Avenue Northwest",
      name: "White House",
      city: "Washington",
      state: "District of Columbia",
      postcode: "20500",
      country: "United States",
      type: "house",
      osm_key: "office",
    },
    geometry: { coordinates: [-77.03655, 38.89764] },
  });
  assert.equal(place.title, "White House");
  assert.match(place.subtitle, /1600 Pennsylvania Avenue Northwest/);
  assert.match(place.subtitle, /Washington/);
  assert.equal(place.lat, 38.89764);
  assert.equal(place.kind, "house");
});

test("typed letters keep narrowing the suggestion list", () => {
  const results = [
    { title: "1600 Pennsylvania Avenue Northwest", subtitle: "Washington, DC", label: "1600 Pennsylvania Avenue Northwest, Washington", lat: 38.9, lon: -77.03 },
    { title: "1600 Pennsylvania Avenue", subtitle: "Bremerton, Washington", label: "1600 Pennsylvania Avenue, Bremerton", lat: 47.57, lon: -122.64 },
  ];
  assert.equal(refineSuggestions(results, "Love's").length, 0);
  const narrowed = refineSuggestions(results, "1600 Pennsylvania Washington DC");
  assert.equal(narrowed.length, 1);
  assert.match(narrowed[0].subtitle, /Washington, DC/);
  const ranked = rankSuggestions("1600 Pennsylvania Ave Washington", [
    { title: "1600 Pennsylvania Avenue", subtitle: "Belpre, Ohio", label: "Belpre", lat: 39.2, lon: -81.5, importance: 0.1 },
    { title: "1600 Pennsylvania Avenue Northwest", subtitle: "Washington, District of Columbia", label: "DC", lat: 38.9, lon: -77.0, importance: 0.1 },
  ]);
  assert.match(ranked[0].subtitle, /District of Columbia/);
  const named = rankSuggestions("1600 Pennsylvania Ave Washington", [
    { title: "1600 Pennsylvania Avenue", subtitle: "Bremerton, Washington", label: "Bremerton", lat: 47.5, lon: -122.6, kind: "house", importance: 0.4 },
    { title: "White House", subtitle: "1600 Pennsylvania Avenue Northwest, Washington, District of Columbia", label: "White House", lat: 38.9, lon: -77.0, kind: "government", category: "office", importance: 0.5 },
  ]);
  assert.equal(named[0].title, "White House");
});

test("a street address does not fill suggestions with truck stops", () => {
  const hits = localStopSuggestions("1600 Pennsylvania Ave", [
    {
      lat: 41.6,
      lon: -87.5,
      tags: { name: "Love's Travel Stop", brand: "Love's", "addr:city": "South Holland", "addr:state": "IL" },
    },
  ]);
  assert.equal(hits.length, 0);
});

test("a city and state query ranks the city above a truck stop", () => {
  const ranked = rankSuggestions("Amarillo TX", [
    { title: "Pilot Travel Center", subtitle: "Amarillo, TX", label: "Pilot", lat: 35.2, lon: -101.8, kind: "truck_stop", importance: 0.4 },
    { title: "Amarillo", subtitle: "Amarillo, Texas", label: "Amarillo, Texas", lat: 35.19, lon: -101.83, kind: "city", category: "place", importance: 0.7 },
  ]);
  assert.equal(ranked[0].title, "Amarillo");
});

test("Ave in an address does not match Travel Center names", () => {
  const hits = localStopSuggestions("1600 Pennsylvania Ave Washington", [
    {
      lat: 41.6,
      lon: -87.5,
      tags: { name: "Love's Travel Stop", brand: "Love's", "addr:city": "South Holland", "addr:state": "IL" },
    },
  ]);
  assert.equal(hits.length, 0);
});

test("local truck stops match brand typing without a network lookup", () => {
  const hits = localStopSuggestions("love amarillo", [
    {
      lat: 35.2,
      lon: -101.8,
      tags: { name: "Love's Travel Stop", brand: "Love's", "addr:city": "Amarillo", "addr:state": "TX" },
    },
    {
      lat: 32.7,
      lon: -96.8,
      tags: { name: "Pilot Travel Center", brand: "Pilot", "addr:city": "Dallas", "addr:state": "TX" },
    },
  ]);
  assert.equal(hits.length, 1);
  assert.match(hits[0].title, /Love/);
});

test("merged suggestions drop the same rooftop twice", () => {
  const first = { title: "Love's", label: "Love's, Amarillo", lat: 35.2, lon: -101.8 };
  const merged = mergeSuggestions([first], [{ ...first, subtitle: "Amarillo, TX" }]);
  assert.equal(merged.length, 1);
});

test("city search still prefers the city over a nearby school", () => {
  const picked = pickBestPlace("Dallas, TX", [
    {
      label: "David W. Carter High School, Dallas, Texas",
      title: "David W. Carter High School",
      lat: 32.64,
      lon: -96.81,
      kind: "school",
      category: "amenity",
      importance: 0.4,
    },
    {
      label: "Dallas, Dallas County, Texas, United States",
      title: "Dallas",
      lat: 32.7767,
      lon: -96.797,
      kind: "city",
      category: "place",
      importance: 0.7,
    },
  ]);
  assert.match(picked.label, /^Dallas, Dallas County/);
  assert.equal(splitPlaceLabel("Willis Tower, Chicago, Illinois").title, "Willis Tower");
});
