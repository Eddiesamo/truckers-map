import assert from "node:assert/strict";
import test from "node:test";

import { brandFor, isMajorBrand } from "../www/js/brands.js";

test("major truck stops get a brand badge", () => {
  assert.equal(brandFor({ tags: { brand: "Love's" } }).label, "Love's");
  assert.equal(brandFor({ tags: { name: "Pilot Travel Center" } }).label, "Pilot");
  assert.equal(brandFor({ tags: { brand: "Flying J" } }).label, "FJ");
  assert.equal(brandFor({ tags: { name: "TA Travel Center" } }).label, "TA");
  assert.equal(isMajorBrand({ tags: { name: "County Line Cafe" } }), false);
});
