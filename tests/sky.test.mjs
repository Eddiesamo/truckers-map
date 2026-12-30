import assert from "node:assert/strict";
import test from "node:test";

import { isNightAt, nightByClock } from "../www/js/sky.js";

test("automatic night uses the clock when there is no location", () => {
  assert.equal(nightByClock(new Date("2026-12-30T23:00:00")), true);
  assert.equal(nightByClock(new Date("2026-12-30T12:00:00")), false);
  assert.equal(isNightAt(null, null, new Date("2026-12-30T23:00:00")), true);
});

test("Des Moines is dark after sunset and light at noon", () => {
  const noon = new Date("2026-06-21T17:00:00Z");
  const late = new Date("2026-06-21T08:00:00Z");
  assert.equal(isNightAt(41.59, -93.62, noon), false);
  assert.equal(isNightAt(41.59, -93.62, late), true);
});
