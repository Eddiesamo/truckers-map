import assert from "node:assert/strict";
import test from "node:test";

import { favoriteFromPlace } from "../www/js/favorites.js";

test("a saved truck stop keeps its name and position", () => {
  const saved = favoriteFromPlace({
    id: "stop/1",
    lat: 35.2,
    lon: -101.8,
    tags: { name: "Love's Travel Stop", brand: "Love's" },
  });
  assert.equal(saved.id, "stop/1");
  assert.equal(saved.label, "Love's Travel Stop");
  assert.equal(saved.lat, 35.2);
});
