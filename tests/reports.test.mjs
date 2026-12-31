import assert from "node:assert/strict";
import test from "node:test";

import { areaDieselPrice, parseDieselPayload, regionForState, stateFromLatLon } from "../www/js/diesel.js";
import { dieselLabel, formatReportAge, parkingLabel, scaleStatus } from "../www/js/reports.js";
import { showerLabel, stopAmenities } from "../www/js/places.js";
import { passByUpdate, SCALE_ENTER_METERS, SCALE_LEAVE_METERS } from "../www/js/scales.js";

test("Texas diesel uses the Gulf Coast weekly average", () => {
  assert.equal(regionForState("TX"), "gulf-coast");
  assert.equal(regionForState("Texas"), "gulf-coast");
  const price = areaDieselPrice(
    { tags: { "addr:state": "IA" } },
    { midwest: { price: 4.503, date: "2026-12-28" }, us: { price: 4.708 } }
  );
  assert.equal(price.price, 4.503);
});

test("a stop without a state tag still uses the regional diesel average", () => {
  assert.equal(stateFromLatLon(41.5868, -93.625), "IA");
  assert.equal(stateFromLatLon(32.7767, -96.797), "TX");
  const table = {
    midwest: { price: 4.503, date: "2026-12-28" },
    "gulf-coast": { price: 4.21, date: "2026-12-28" },
    us: { price: 4.708 },
  };
  assert.equal(areaDieselPrice({ lat: 41.5868, lon: -93.625, tags: {} }, table).price, 4.503);
  assert.equal(areaDieselPrice({ lat: 32.7767, lon: -96.797, tags: {} }, table).price, 4.21);
});

test("diesel payload keeps the regional weekly prices", () => {
  const regions = parseDieselPayload({
    data_as_of: "2026-12-28",
    data: [
      { id: "number/doe-diesel-price", values: [{ value: 4.708, date: "2026-12-28", series: "US average" }] },
      { id: "region/midwest", values: [{ value: 4.503, date: "2026-12-28", series: "Midwest" }] },
    ],
  });
  assert.equal(regions.us.price, 4.708);
  assert.equal(regions.midwest.price, 4.503);
});

test("a weigh station stays open unless a driver reports it closed", () => {
  assert.equal(scaleStatus("scale/1", {}).status, "open");
  assert.equal(scaleStatus("scale/1", {}).summary, "No driver report yet · assumed open");
  const now = Date.now();
  const closed = scaleStatus("scale/1", {
    "scale/1": { scale: "closed", scaleUpdatedAt: now - 8 * 60 * 1000, scaleHistory: [{ status: "closed", at: now - 8 * 60 * 1000 }] },
  }, now);
  assert.equal(closed.status, "closed");
  assert.equal(closed.summary, "Last reported closed · 8 min ago");
  const old = scaleStatus("scale/1", {
    "scale/1": { scale: "closed", scaleUpdatedAt: now - 13 * 60 * 60 * 1000, scaleHistory: [{ status: "closed", at: now - 13 * 60 * 60 * 1000 }] },
  }, now);
  assert.equal(old.status, "closed");
  assert.equal(old.stale, true);
  assert.match(old.summary, /report is old/);
  assert.equal(formatReportAge(now - 2 * 60 * 60 * 1000, now), "2 hr ago");
});

test("driving past a scale without tapping Closed records open", () => {
  const passing = new Map();
  const place = { id: "scale/9" };
  assert.equal(passByUpdate(passing, place, SCALE_ENTER_METERS - 10).action, "show");
  assert.equal(passByUpdate(passing, place, SCALE_LEAVE_METERS + 10).action, "left-open");
});

test("every truck stop card shows a shower line", () => {
  assert.equal(showerLabel({ shower: "yes" }), "Showers");
  assert.equal(showerLabel({ showers: "no" }), "No showers");
  assert.equal(showerLabel({}), "");
  const amenities = stopAmenities({});
  assert.equal(amenities.some((item) => item.label === "Showers unknown"), true);
});

test("a driver parking report beats a missing space count", () => {
  const place = { id: "stop/2", category: "truck_stop", tags: {} };
  assert.equal(parkingLabel(place, {}), "");
  assert.equal(parkingLabel(place, { "stop/2": { parkingSpaces: 86 } }), "86 truck spaces");
  assert.equal(
    dieselLabel(place, { price: 4.5 }, { "stop/2": { dieselPrice: 4.29 } }).text,
    "Diesel $4.29"
  );
  assert.equal(dieselLabel(place, { price: 4.5 }, {}).text, "Diesel $4.50 avg");
});
