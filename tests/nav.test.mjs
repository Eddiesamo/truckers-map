import assert from "node:assert/strict";
import test from "node:test";

import {
  cameraModeForZoom,
  formatSpeedMph,
  formatDistance,
  formatDuration,
  formatManeuver,
  headingDelta,
  isOffRoute,
  isStopped,
  maneuverIcon,
  nextTravelHeading,
  nearestOnRoute,
  pointAtDistance,
  progressAlongRoute,
  accuracyRing,
  remainingAfter,
  routeCruiseMps,
  splitRouteAtProgress,
  routeProgressRatio,
  speedFromFixes,
  voicePrompt,
} from "../www/js/nav.js";
import { pickBestPlace } from "../www/js/geocode.js";
import {
  constructionDelaySeconds,
  constructionFromElements,
  isSlowTraffic,
  nextZoneAhead,
  trafficDelaySeconds,
  zonesOnRoute,
} from "../www/js/traffic.js";
import { buildRouteUrl, buildValhallaBody, decodePolyline, parseOsrmRoute, parseValhallaRoute } from "../www/js/routing.js";
import { formatProfileSummary, profileToMetric } from "../www/js/truck-profile.js";
import { parseMaxspeedMph, pickSpeedLimit } from "../www/js/speedlimit.js";
import { conflictsNearRoute, restrictionConflicts, routeCheckBoxes } from "../www/js/restrictions.js";

const dallas = { lat: 32.645, lon: -96.81, label: "Dallas, TX" };
const amarillo = { lat: 35.2219, lon: -101.8313, label: "Amarillo, TX" };

// Tiny eastbound route: three points, two driving steps, then arrive.
const sampleRoute = {
  distanceMeters: 2000,
  durationSeconds: 200,
  coordinates: [
    { lat: 32.65, lon: -96.81 },
    { lat: 32.65, lon: -96.80 },
    { lat: 32.65, lon: -96.79 },
  ],
  steps: [
    {
      maneuverType: "depart",
      modifier: "east",
      street: "Main Street",
      distanceMeters: 1000,
      durationSeconds: 100,
      instruction: "Head out on Main Street",
      icon: "depart",
    },
    {
      maneuverType: "turn",
      modifier: "left",
      street: "Oak Avenue",
      distanceMeters: 1000,
      durationSeconds: 100,
      instruction: "Turn left onto Oak Avenue",
      icon: "left",
    },
    {
      maneuverType: "arrive",
      modifier: "right",
      street: "Oak Avenue",
      distanceMeters: 0,
      durationSeconds: 0,
      instruction: "Arrive at destination",
      icon: "arrive",
    },
  ],
};

const osrmFixture = {
  code: "Ok",
  routes: [
    {
      distance: 1609.344,
      duration: 180,
      geometry: {
        type: "LineString",
        coordinates: [
          [-96.81, 32.645],
          [-96.80, 32.645],
        ],
      },
      legs: [
        {
          steps: [
            {
              distance: 1609.344,
              duration: 180,
              name: "Lyndon B Johnson Freeway",
              ref: "I 635",
              maneuver: {
                type: "depart",
                modifier: "right",
                location: [-96.81, 32.645],
                bearing_after: 90,
              },
            },
            {
              distance: 0,
              duration: 0,
              name: "Lyndon B Johnson Freeway",
              maneuver: {
                type: "arrive",
                modifier: "right",
                location: [-96.80, 32.645],
                bearing_after: 90,
              },
            },
          ],
        },
      ],
    },
  ],
};

test("short hops are shown in feet, longer ones in miles", () => {
  assert.equal(formatDistance(20), "70 ft");
  assert.equal(formatDistance(160.9344), "0.1 mi");
  assert.equal(formatDistance(1609.344), "1.0 mi");
  assert.equal(formatDistance(16093.44), "10 mi");
});

test("drive time uses hours and minutes", () => {
  assert.equal(formatDuration(90), "2 min");
  assert.equal(formatDuration(3600), "1 hr");
  assert.equal(formatDuration(5400), "1 hr 30 min");
});

test("maneuver text and icons cover the common OSRM turns", () => {
  assert.equal(
    formatManeuver({ maneuverType: "turn", modifier: "left", street: "Oak Avenue" }),
    "Turn left onto Oak Avenue"
  );
  assert.equal(
    formatManeuver({ maneuverType: "off ramp", modifier: "slight right", street: "I 40" }),
    "Take the exit slight right onto I 40"
  );
  assert.equal(formatManeuver({ maneuverType: "arrive" }), "Arrive at destination");
  assert.equal(maneuverIcon({ maneuverType: "turn", modifier: "right" }), "right");
  assert.equal(maneuverIcon({ maneuverType: "roundabout" }), "roundabout");
  assert.match(
    voicePrompt({ maneuverType: "turn", modifier: "left", street: "Oak Avenue" }, 400),
    /Oak Avenue/
  );
});

test("OSRM JSON becomes a route the map can draw", () => {
  const route = parseOsrmRoute(osrmFixture, dallas, amarillo);
  assert.equal(route.provider, "osrm");
  assert.equal(route.profile, "driving");
  assert.equal(route.coordinates.length, 2);
  assert.equal(route.coordinates[0].lat, 32.645);
  assert.equal(route.coordinates[0].lon, -96.81);
  assert.equal(route.steps.length, 2);
  assert.match(route.steps[0].instruction, /Lyndon B Johnson Freeway/);
  assert.match(route.disclaimer, /truck routing server was unavailable/);
});

test("a missing OSRM route is a clear error", () => {
  assert.throws(() => parseOsrmRoute({ code: "NoRoute", routes: [] }, dallas, amarillo), /No driving route/);
});

test("Dallas, TX prefers the city over a nearby school", () => {
  const picked = pickBestPlace("Dallas, TX", [
    {
      label: "David W. Carter High School, Dallas, Texas",
      lat: 32.64,
      lon: -96.81,
      kind: "school",
      category: "amenity",
      importance: 0.4,
    },
    {
      label: "Dallas, Dallas County, Texas, United States",
      lat: 32.7767,
      lon: -96.797,
      kind: "city",
      category: "place",
      importance: 0.7,
    },
  ]);
  assert.match(picked.label, /^Dallas, Dallas County/);
});

test("the routing URL uses lon,lat order and the configured profile", () => {
  const url = buildRouteUrl(dallas, amarillo);
  assert.match(url, /router\.project-osrm\.org\/route\/v1\/driving\//);
  assert.match(url, /-96\.81,32\.645;-101\.8313,35\.2219/);
  assert.match(url, /steps=true/);
});

test("nearest point snaps to the route and reports distance off the line", () => {
  const onLine = nearestOnRoute({ lat: 32.65, lon: -96.805 }, sampleRoute.coordinates);
  assert.ok(onLine.distanceMeters < 5);
  assert.ok(onLine.progressMeters > 400);
  const off = nearestOnRoute({ lat: 32.66, lon: -96.805 }, sampleRoute.coordinates);
  assert.ok(off.distanceMeters > 1000);
  assert.equal(isOffRoute(off.distanceMeters, 80), true);
  assert.equal(isOffRoute(onLine.distanceMeters, 80), false);
});

test("step progression walks from depart to the left turn to arrival", () => {
  const start = progressAlongRoute(sampleRoute.coordinates[0], sampleRoute);
  assert.equal(start.stepIndex, 0);
  assert.equal(start.offRoute, false);
  assert.ok(start.remainingMeters > 1900);

  const mid = progressAlongRoute({ lat: 32.65, lon: -96.80 }, sampleRoute);
  assert.equal(mid.stepIndex, 1);
  assert.ok(mid.distanceToManeuver > 800);

  const end = progressAlongRoute(sampleRoute.coordinates[2], sampleRoute);
  assert.equal(end.arrived, true);
  assert.ok(end.remainingMeters < 50);
});

test("speed and route progress read in cab units", () => {
  assert.equal(formatSpeedMph(14.7), "33");
  assert.equal(Math.round(routeCruiseMps({ distanceMeters: 1609.344, durationSeconds: 120 })), 13);
  assert.equal(routeProgressRatio(500, 2000), 0.75);
  const mph = formatSpeedMph(
    speedFromFixes(
      { lat: 32.65, lon: -96.81, time: 0 },
      { lat: 32.65, lon: -96.809, time: 4000 }
    )
  );
  assert.ok(Number(mph) > 40);
});

test("zooming out leaves close follow so Recenter can restore it", () => {
  assert.equal(cameraModeForZoom(16, 16), "close");
  assert.equal(cameraModeForZoom(15, 16), "free");
  assert.equal(cameraModeForZoom(12, 16), "free");
  assert.equal(cameraModeForZoom(6, 16), "free");
});

test("a stopped truck keeps its last heading instead of spinning", () => {
  assert.equal(isStopped(0.2, null, null), true);
  assert.equal(isStopped(12, null, null), false);
  const held = nextTravelHeading(
    { lat: 32.65, lon: -96.81, heading: 88, time: 1000 },
    { lat: 32.65, lon: -96.81, heading: 210, speedMps: 0.1, time: 1400 }
  );
  assert.equal(held.heading, 88);
  assert.equal(held.frozen, true);
});

test("travel heading uses GPS while moving and eases toward the new course", () => {
  assert.equal(headingDelta(350, 10), 20);
  const first = nextTravelHeading(null, { lat: 32.65, lon: -96.81, heading: 90, speedMps: 18 });
  assert.equal(first.heading, 90);
  const turned = nextTravelHeading(
    { lat: 32.65, lon: -96.81, heading: 90, time: 1000 },
    { lat: 32.65, lon: -96.809, heading: 120, speedMps: 18, time: 1400 }
  );
  assert.ok(turned.heading > 90);
  assert.ok(turned.heading < 120);
  const fromMotion = nextTravelHeading(
    { lat: 32.65, lon: -96.81, heading: 90, time: 1000 },
    { lat: 32.65, lon: -96.809, heading: null, speedMps: 18, time: 1400 }
  );
  assert.ok(fromMotion.heading > 80 && fromMotion.heading < 100);
});

test("truck profile converts cab units and Valhalla body uses metric limits", () => {
  const metric = profileToMetric({
    heightFt: 13,
    heightIn: 6,
    widthFt: 8.5,
    lengthFt: 70,
    weightLb: 80000,
    axles: 5,
    hazmat: true,
  });
  assert.ok(Math.abs(metric.heightM - 4.1148) < 0.01);
  assert.ok(metric.weightTons > 36 && metric.weightTons < 37);
  const body = buildValhallaBody(dallas, amarillo, metric, [{ lat: 35.2, lon: -101.8 }]);
  assert.equal(body.locations.length, 3);
  assert.equal(body.costing, "truck");
  assert.equal(body.costing_options.truck.hazmat, true);
  assert.match(formatProfileSummary(metric), /13'6"/);
});

test("speed limits and truck conflicts read OSM tags", () => {
  assert.equal(parseMaxspeedMph("70 mph"), 70);
  assert.equal(parseMaxspeedMph("100"), 62);
  assert.equal(parseMaxspeedMph("signals"), null);
  const picked = pickSpeedLimit(
    [
      { tags: { maxspeed: "70 mph", name: "Lyndon B Johnson Freeway", ref: "I 20" } },
      { tags: { maxspeed: "30 mph", name: "Frontage Road" } },
    ],
    "Lyndon B Johnson Freeway"
  );
  assert.equal(picked.mph, 70);
  const conflicts = restrictionConflicts(
    { maxheight: "12'6\"", hgv: "no", hazmat: "no" },
    { heightFt: 13, heightIn: 6, hazmat: true }
  );
  assert.ok(conflicts.some((line) => /Height/.test(line)));
  assert.ok(conflicts.some((line) => /Trucks not allowed/.test(line)));
  assert.ok(conflicts.some((line) => /Hazardous/.test(line)));
});

test("a long route is split into boxes that can be checked for bridges and weights", () => {
  const route = [];
  for (let i = 0; i <= 20; i += 1) {
    route.push({ lat: 32.7 + i * 0.4, lon: -96.8 - i * 0.3 });
  }
  const boxes = routeCheckBoxes(route);
  assert.ok(boxes.length >= 2);
  assert.ok(boxes.every((box) => box.north - box.south < 1.1 && box.east - box.west < 1.1));
  const warnings = conflictsNearRoute(
    [
      {
        type: "way",
        id: 1,
        tags: { name: "Low bridge", maxheight: "12'6\"", highway: "secondary" },
        geometry: [{ lat: 32.7, lon: -96.8 }, { lat: 32.701, lon: -96.8 }],
      },
      {
        type: "way",
        id: 2,
        tags: { name: "Far bridge", maxheight: "12'0\"", highway: "secondary" },
        geometry: [{ lat: 33.4, lon: -97.6 }, { lat: 33.401, lon: -97.6 }],
      },
    ],
    route,
    { heightFt: 13, heightIn: 6 }
  );
  assert.equal(warnings.length, 1);
  assert.equal(warnings[0].name, "Low bridge");
});

test("Valhalla truck JSON becomes a route the map can draw", () => {
  // Encoded polyline for two nearby Dallas points, precision 6.
  const shape = "_p~iF~ps|U_ulLnnqC_mqNvxq`@";
  const decoded = decodePolyline("_p~iF~ps|U_ulLnnqC_mqNvxq`@", 5);
  assert.equal(decoded.length, 3);
  const route = parseValhallaRoute(
    {
      trip: {
        status: 0,
        summary: { length: 2.344, time: 432 },
        legs: [
          {
            shape: encodeTestShape(),
            maneuvers: [
              { type: 1, instruction: "Drive east.", length: 0.2, time: 20, begin_shape_index: 0 },
              { type: 10, instruction: "Turn right onto Main Street.", street_names: ["Main Street"], length: 1, time: 40, begin_shape_index: 1 },
              { type: 4, instruction: "Arrive.", length: 0, time: 0, begin_shape_index: 2 },
            ],
          },
        ],
      },
    },
    dallas,
    amarillo
  );
  assert.equal(route.provider, "valhalla");
  assert.equal(route.profile, "truck");
  assert.ok(route.coordinates.length >= 2);
  assert.equal(route.steps[1].icon, "right");
  assert.match(route.disclaimer, /Truck route/);
  assert.ok(shape.length > 0);
});

function encodeTestShape() {
  // Tiny hand-built polyline is unnecessary; reuse a known decode pair
  // by encoding with the same precision the parser expects.
  const points = [
    { lat: 32.645, lon: -96.81 },
    { lat: 32.644, lon: -96.80 },
    { lat: 32.642, lon: -96.79 },
  ];
  let lastLat = 0;
  let lastLon = 0;
  let output = "";
  for (const point of points) {
    const lat = Math.round(point.lat * 1e6);
    const lon = Math.round(point.lon * 1e6);
    output += encodeSigned(lat - lastLat) + encodeSigned(lon - lastLon);
    lastLat = lat;
    lastLon = lon;
  }
  return output;
}

function encodeSigned(value) {
  let next = value < 0 ? ~(value << 1) : value << 1;
  let output = "";
  while (next >= 0x20) {
    output += String.fromCharCode((0x20 | (next & 0x1f)) + 63);
    next >>= 5;
  }
  output += String.fromCharCode(next + 63);
  return output;
}

test("the route splits at the truck so the road ahead stays the guidance line", () => {
  const split = splitRouteAtProgress(sampleRoute.coordinates, 1000);
  assert.ok(split.traveled.length >= 2);
  assert.ok(split.remaining.length >= 2);
  assert.equal(split.traveled[split.traveled.length - 1].lat, split.remaining[0].lat);
  assert.equal(split.traveled[split.traveled.length - 1].lon, split.remaining[0].lon);
  const ring = accuracyRing(32.65, -96.81, 25);
  assert.equal(ring.length, 49);
  assert.ok(Math.abs(ring[0].lat - ring[ring.length - 1].lat) < 1e-9);
});

test("construction and slow traffic add delay to the arrival estimate", () => {
  const zones = constructionFromElements([
    {
      type: "way",
      id: 9,
      tags: { highway: "construction", name: "East R L Thornton Freeway" },
      geometry: [
        { lat: 32.776, lon: -96.797 },
        { lat: 32.777, lon: -96.796 },
      ],
    },
  ]);
  const onRoute = zonesOnRoute(zones, [
    { lat: 32.776, lon: -96.797 },
    { lat: 32.78, lon: -96.79 },
  ]);
  assert.equal(onRoute.length, 1);
  const beside = zonesOnRoute(
    [{ ...zones[0], lat: 32.7764, lon: -96.797, name: "Side Street", geometry: [{ lat: 32.7764, lon: -96.797 }] }],
    [
      { lat: 32.776, lon: -96.797 },
      { lat: 32.78, lon: -96.79 },
    ],
    ["East R L Thornton Freeway"]
  );
  assert.equal(beside.length, 0);
  assert.ok(onRoute[0].geometry.length >= 2);
  assert.equal(nextZoneAhead(onRoute, 0).name, "East R L Thornton Freeway");
  assert.ok(constructionDelaySeconds(onRoute, 24) >= 45);
  assert.equal(isSlowTraffic(8, 24), true);
  assert.ok(trafficDelaySeconds(10000, 400, 8, 5) > 0);
  assert.equal(trafficDelaySeconds(10000, 400, 8, 1), 0);
});

test("remaining miles and ETA shrink as the driver moves along", () => {
  const halfway = remainingAfter(sampleRoute, 1000);
  assert.equal(Math.round(halfway.remainingMeters), 1000);
  assert.equal(Math.round(halfway.remainingSeconds), 100);
  const point = pointAtDistance(sampleRoute.coordinates, 1000);
  assert.ok(Math.abs(point.lon - -96.80) < 0.002);
});
