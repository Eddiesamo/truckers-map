import assert from "node:assert/strict";
import test from "node:test";

import {
  applyCommercialGpsStyle,
  MAP_THEME,
  ROAD_HIERARCHY,
  ROUTE_STYLE,
  ROUTE_WIDTHS,
  roadPaintFor,
  roadWidthAt,
  STYLE_LAYER_IDS,
  satelliteStyle,
} from "../www/js/map-style.js";

function stubStyle() {
  return {
    version: 8,
    layers: [
      { id: "background", type: "background", paint: { "background-color": "#f8f4f0" } },
      { id: "water", type: "fill", paint: { "fill-color": "rgb(158,189,255)" } },
      {
        id: "waterway_line_label",
        type: "symbol",
        layout: { "text-field": ["get", "name"] },
        paint: { "text-color": "#74aee9" },
      },
      { id: "waterway_river", type: "line", paint: { "line-color": "#a0c8f0" } },
      { id: "park", type: "fill", paint: { "fill-color": "#d8e8c8" } },
      { id: "park_outline", type: "line", paint: { "line-color": "#c5dfc0" } },
      {
        id: "road_motorway_casing",
        type: "line",
        paint: {
          "line-color": "#e9ac77",
          "line-width": ["interpolate", ["exponential", 1.2], ["zoom"], 7, 1.75, 20, 22],
        },
      },
      {
        id: "road_motorway",
        type: "line",
        paint: {
          "line-color": "#fc8",
          "line-width": ["interpolate", ["exponential", 1.2], ["zoom"], 7, 1, 20, 18],
        },
      },
      {
        id: "road_trunk_primary_casing",
        type: "line",
        filter: ["match", ["get", "class"], ["primary", "trunk"], true, false],
        paint: {
          "line-color": "#e9ac77",
          "line-width": ["interpolate", ["exponential", 1.2], ["zoom"], 7, 1.75, 20, 22],
        },
      },
      {
        id: "road_trunk_primary",
        type: "line",
        filter: ["match", ["get", "class"], ["primary", "trunk"], true, false],
        paint: {
          "line-color": "#fea",
          "line-width": ["interpolate", ["exponential", 1.2], ["zoom"], 7, 1, 20, 18],
        },
      },
      {
        id: "road_secondary_tertiary",
        type: "line",
        paint: {
          "line-color": "#fea",
          "line-width": ["interpolate", ["exponential", 1.2], ["zoom"], 8, 0.5, 20, 13],
        },
      },
      {
        id: "road_minor",
        type: "line",
        paint: {
          "line-color": "#fff",
          "line-width": ["interpolate", ["exponential", 1.2], ["zoom"], 14, 2.5, 20, 18],
        },
      },
      {
        id: "highway-name-major",
        type: "symbol",
        minzoom: 12.2,
        filter: ["match", ["get", "class"], ["primary", "secondary", "tertiary", "trunk"], true, false],
        layout: { "text-field": ["get", "name"] },
        paint: { "text-color": "#666" },
      },
      {
        id: "highway-shield-us-interstate",
        type: "symbol",
        layout: { "text-field": ["get", "ref"], "symbol-spacing": 200 },
        paint: { "text-color": "#000" },
      },
      { id: "poi_r1", type: "symbol", paint: { "text-color": "#666" } },
      { id: "building", type: "fill", paint: { "fill-color": "#ccc", "fill-outline-color": "#fff" } },
      {
        id: "building-3d",
        type: "fill-extrusion",
        paint: { "fill-extrusion-color": "#ccc", "fill-extrusion-opacity": 0.6 },
      },
    ],
  };
}

test("commercial style turns land and water into a light driving theme", () => {
  const style = applyCommercialGpsStyle(stubStyle());
  const background = style.layers.find((layer) => layer.id === "background");
  const water = style.layers.find((layer) => layer.id === "water");
  assert.equal(background.paint["background-color"], MAP_THEME.land);
  assert.equal(water.paint["fill-color"], MAP_THEME.water);
  assert.equal(style.layers.find((layer) => layer.id === "park").paint["fill-color"], MAP_THEME.land);
  assert.equal(style.layers.find((layer) => layer.id === "park_outline").layout.visibility, "none");
  assert.equal(water.paint["fill-outline-color"], MAP_THEME.water);
  assert.equal(MAP_THEME.land, "#f3f0e8");
  assert.equal(MAP_THEME.motorway, "#7a5fbf");
  assert.equal(style.layers.some((layer) => layer.id === "poi_r1"), false);
  assert.equal(style.layers.find((layer) => layer.id === "building-3d").layout.visibility, "none");
  assert.equal(style.layers.find((layer) => layer.id === "building").paint["fill-outline-color"], MAP_THEME.building);
  const waterLabel = style.layers.find((layer) => layer.id === "waterway_line_label");
  assert.equal(waterLabel.paint["line-color"], undefined);
  assert.equal(style.layers.find((layer) => layer.id === "waterway_river").paint["line-color"], MAP_THEME.waterway);
  const motorway = style.layers.find((layer) => layer.id === "road_motorway");
  assert.equal(motorway.layout["line-cap"], "round");
  assert.equal(motorway.layout["line-join"], "round");
});

test("road hierarchy keeps interstates thicker and brighter than local streets", () => {
  const style = applyCommercialGpsStyle(stubStyle());
  assert.equal(roadPaintFor(style, "road_motorway"), MAP_THEME.motorway);
  assert.equal(roadPaintFor(style, "road_trunk"), MAP_THEME.trunk);
  assert.equal(roadPaintFor(style, "road_trunk_primary"), MAP_THEME.primary);
  assert.equal(roadPaintFor(style, "road_secondary_tertiary"), MAP_THEME.secondary);
  assert.equal(roadPaintFor(style, "road_minor"), MAP_THEME.minor);
  assert.ok(roadWidthAt(style, "road_motorway", 14) > roadWidthAt(style, "road_secondary_tertiary", 14));
  assert.ok(roadWidthAt(style, "road_trunk", 14) > roadWidthAt(style, "road_minor", 14));
  assert.equal(ROAD_HIERARCHY[0].id, "motorway");
});

test("shields and motorway names stay on the light style", () => {
  const style = applyCommercialGpsStyle(stubStyle());
  assert.ok(style.layers.some((layer) => layer.id === "highway-name-motorway"));
  assert.ok(style.layers.some((layer) => layer.id === "highway-shield-us-interstate"));
  const shield = style.layers.find((layer) => layer.id === "highway-shield-us-interstate");
  assert.equal(shield.layout["symbol-spacing"], 340);
  assert.deepEqual(STYLE_LAYER_IDS.shields[0], "highway-shield-us-interstate");
});

test("satellite style keeps sharp imagery and road labels on top", () => {
  const style = satelliteStyle("https://example.test/img/{z}/{y}/{x}", "Imagery", "https://example.test/roads/{z}/{y}/{x}", "https://example.test/places/{z}/{y}/{x}");
  assert.equal(style.sources.satellite.maxzoom, 19);
  assert.ok(style.layers.some((layer) => layer.id === "satellite-roads"));
  assert.ok(style.layers.some((layer) => layer.id === "satellite-places"));
  assert.ok(style.layers.find((layer) => layer.id === "satellite").paint["raster-contrast"] > 0);
});

test("the active route stays a thin blue line that leaves the road visible", () => {
  assert.equal(ROUTE_STYLE.fill, "#1a73e8");
  assert.ok(ROUTE_STYLE.fillWidth <= 6);
  assert.ok(ROUTE_STYLE.casingWidth > ROUTE_STYLE.fillWidth);
  assert.equal(ROUTE_WIDTHS.fill[0], "interpolate");
  const fillAtPov = ROUTE_WIDTHS.fill[ROUTE_WIDTHS.fill.indexOf(17) + 1];
  assert.ok(fillAtPov <= 10);
  assert.ok(fillAtPov >= 7);
});

test("night style darkens land and keeps purple highways", () => {
  const style = applyCommercialGpsStyle(stubStyle(), { night: true });
  const background = style.layers.find((layer) => layer.id === "background");
  assert.equal(background.paint["background-color"], "#3a4654");
  assert.equal(roadPaintFor(style, "road_motorway"), "#c4b4f5");
});
