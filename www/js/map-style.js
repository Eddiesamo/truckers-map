// Dark commercial-GPS map style.
//
// The app still downloads the free OpenFreeMap Liberty vector style
// (no API key). This file recolors those layers in code so the map
// looks like a night / long-haul truck GPS: charcoal land, muted
// water, and a clear road hierarchy a driver can read at a glance.
//
// Liberty is the starting point because it already has US interstate
// shields, US highway shields, and street-name layers. The dark
// OpenFreeMap style is simpler and drops those shields.

export const MAP_THEME = {
  land: "#1a222b",
  landAlt: "#1e2832",
  park: "#1a2a22",
  wood: "#17241d",
  water: "#122433",
  waterway: "#1b3a4d",
  building: "#24303a",
  building3d: "#2a3844",
  boundary: "#4b5b6b",
  label: "#e8eef4",
  labelMuted: "#b7c3d0",
  halo: "#10161c",
  motorway: "#f0b429",
  motorwayCasing: "#8a5a10",
  trunk: "#e07a3d",
  trunkCasing: "#7a3e16",
  primary: "#d7c4a3",
  primaryCasing: "#6d5c42",
  secondary: "#9aabbc",
  secondaryCasing: "#4a5968",
  minor: "#5c6b7a",
  minorCasing: "#2c3844",
  service: "#4a5562",
  path: "#3d4a56",
  rail: "#3a4550",
};

// High-contrast navigation line. Cyan fill, near-black casing, cyan glow.
export const ROUTE_STYLE = {
  glow: "#22d3ee",
  glowWidth: 20,
  glowOpacity: 0.38,
  glowBlur: 1.4,
  casing: "#041018",
  casingWidth: 13,
  fill: "#22d3ee",
  fillWidth: 8,
  dash: "#e0fbff",
  dashWidth: 2.4,
};

// Close 3D driving zoom makes a fixed 8px line look thin next to
// the amber interstates. These grow with zoom.
export const ROUTE_WIDTHS = {
  glow: ["interpolate", ["linear"], ["zoom"], 10, 14, 14, 20, 17, 28, 20, 34],
  casing: ["interpolate", ["linear"], ["zoom"], 10, 10, 14, 15, 17, 22, 20, 28],
  fill: ["interpolate", ["linear"], ["zoom"], 10, 7, 14, 11, 17, 16, 20, 22],
  dash: ["interpolate", ["linear"], ["zoom"], 10, 1.8, 17, 3.2, 20, 4],
};

export const ROAD_HIERARCHY = [
  { id: "motorway", fill: MAP_THEME.motorway, casing: MAP_THEME.motorwayCasing, widthFactor: 1.38 },
  { id: "trunk", fill: MAP_THEME.trunk, casing: MAP_THEME.trunkCasing, widthFactor: 1.24 },
  { id: "primary", fill: MAP_THEME.primary, casing: MAP_THEME.primaryCasing, widthFactor: 1.12 },
  { id: "secondary", fill: MAP_THEME.secondary, casing: MAP_THEME.secondaryCasing, widthFactor: 1.04 },
  { id: "minor", fill: MAP_THEME.minor, casing: MAP_THEME.minorCasing, widthFactor: 0.92 },
];

export const STYLE_LAYER_IDS = {
  shields: ["highway-shield-us-interstate", "road_shield_us", "highway-shield-non-us"],
  roadNames: ["highway-name-motorway", "highway-name-major", "highway-name-minor"],
};

// A blank dark canvas used while the vector style downloads, and as
// a last-ditch fallback if that download fails.
export function darkPlaceholderStyle() {
  return {
    version: 8,
    sources: {},
    layers: [{ id: "background", type: "background", paint: { "background-color": MAP_THEME.land } }],
  };
}

export function rasterFallbackStyle(tileUrl, attribution) {
  return {
    version: 8,
    sources: {
      osm: {
        type: "raster",
        tiles: [tileUrl],
        tileSize: 256,
        attribution,
        maxzoom: 19,
      },
    },
    layers: [
      { id: "background", type: "background", paint: { "background-color": MAP_THEME.land } },
      { id: "osm", type: "raster", source: "osm" },
    ],
  };
}

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

function scaleWidth(width, factor) {
  if (typeof width === "number") return width * factor;
  if (!Array.isArray(width) || width[0] !== "interpolate") return width;
  const next = clone(width);
  for (let i = 4; i < next.length; i += 2) {
    if (typeof next[i] === "number") next[i] = Number((next[i] * factor).toFixed(2));
  }
  return next;
}

function setPaint(layer, key, value) {
  layer.paint = layer.paint || {};
  layer.paint[key] = value;
}

function replaceClassMatch(filter, classes) {
  if (!Array.isArray(filter)) return filter;
  if (
    filter[0] === "match" &&
    Array.isArray(filter[1]) &&
    filter[1][0] === "get" &&
    filter[1][1] === "class"
  ) {
    return ["match", ["get", "class"], classes, true, false];
  }
  return filter.map((item) => (Array.isArray(item) ? replaceClassMatch(item, classes) : item));
}

const ROAD_WIDTHS = {
  motorway: ["interpolate", ["exponential", 1.2], ["zoom"], 5, 1.4, 8, 3.4, 12, 6.4, 16, 12, 20, 26],
  motorwayCasing: ["interpolate", ["exponential", 1.2], ["zoom"], 5, 2.2, 8, 4.6, 12, 8.2, 16, 15, 20, 30],
  trunk: ["interpolate", ["exponential", 1.2], ["zoom"], 6, 1.1, 10, 3.2, 14, 7.2, 20, 22],
  trunkCasing: ["interpolate", ["exponential", 1.2], ["zoom"], 6, 1.8, 10, 4.4, 14, 9.2, 20, 26],
  primary: ["interpolate", ["exponential", 1.2], ["zoom"], 7, 0.9, 11, 2.4, 14, 5.4, 20, 18],
  primaryCasing: ["interpolate", ["exponential", 1.2], ["zoom"], 7, 1.5, 11, 3.4, 14, 7, 20, 22],
  secondary: ["interpolate", ["exponential", 1.2], ["zoom"], 8, 0.6, 12, 1.8, 14, 3.6, 20, 14],
  secondaryCasing: ["interpolate", ["exponential", 1.2], ["zoom"], 8, 1.1, 12, 2.6, 14, 4.8, 20, 17],
  minor: ["interpolate", ["exponential", 1.2], ["zoom"], 13, 0.4, 14, 1.6, 16, 3.2, 20, 12],
  minorCasing: ["interpolate", ["exponential", 1.2], ["zoom"], 13, 0.8, 14, 2.2, 16, 4.2, 20, 14],
};

function paintRoad(layer, fill, casing, widthKey) {
  if (!layer) return;
  const widths = ROAD_WIDTHS[widthKey];
  if (widths) setPaint(layer, "line-width", widths);
  else if (layer.paint?.["line-width"]) {
    setPaint(layer, "line-width", scaleWidth(layer.paint["line-width"], 1));
  }
  if (layer.id.includes("casing")) setPaint(layer, "line-color", casing);
  else setPaint(layer, "line-color", fill);
}

function findLayer(style, id) {
  return style.layers.find((layer) => layer.id === id);
}

function insertAfter(style, afterId, layer) {
  const index = style.layers.findIndex((item) => item.id === afterId);
  if (index === -1) style.layers.push(layer);
  else style.layers.splice(index + 1, 0, layer);
}

// Liberty draws US highways (trunk) and primary roads as one layer.
// Split them so a trucker can tell a US highway from a city arterial.
function splitTrunkFromPrimary(style) {
  const pairs = [
    ["road_trunk_primary_casing", "road_trunk_casing"],
    ["road_trunk_primary", "road_trunk"],
    ["tunnel_trunk_primary_casing", "tunnel_trunk_casing"],
    ["tunnel_trunk_primary", "tunnel_trunk"],
    ["bridge_trunk_primary_casing", "bridge_trunk_casing"],
    ["bridge_trunk_primary", "bridge_trunk"],
  ];
  for (const [sourceId, trunkId] of pairs) {
    const source = findLayer(style, sourceId);
    if (!source || findLayer(style, trunkId)) continue;
    source.filter = replaceClassMatch(source.filter, ["primary"]);
    const trunk = clone(source);
    trunk.id = trunkId;
    trunk.filter = replaceClassMatch(trunk.filter, ["trunk"]);
    insertAfter(style, sourceId, trunk);
  }
}

function addMotorwayNames(style) {
  if (findLayer(style, "highway-name-motorway")) return;
  const major = findLayer(style, "highway-name-major");
  if (!major) return;
  const motorway = clone(major);
  motorway.id = "highway-name-motorway";
  motorway.minzoom = 11;
  motorway.filter = ["==", ["get", "class"], "motorway"];
  motorway.layout = motorway.layout || {};
  motorway.layout["text-size"] = ["interpolate", ["linear"], ["zoom"], 11, 12, 14, 14];
  insertAfter(style, "highway-name-major", motorway);
}

function recolorLand(layer) {
  const id = layer.id;
  if (id === "background") setPaint(layer, "background-color", MAP_THEME.land);
  if (id === "natural_earth") setPaint(layer, "raster-opacity", 0.08);
  if (id === "park" || id === "landuse_pitch" || id === "landuse_track") {
    setPaint(layer, "fill-color", MAP_THEME.park);
    setPaint(layer, "fill-opacity", 0.85);
  }
  if (id === "park_outline") setPaint(layer, "line-color", "#24382c");
  if (id === "landcover_wood") {
    setPaint(layer, "fill-color", MAP_THEME.wood);
    setPaint(layer, "fill-opacity", 0.7);
  }
  if (id === "landcover_grass" || id === "landcover_wetland") {
    setPaint(layer, "fill-color", MAP_THEME.park);
    setPaint(layer, "fill-opacity", 0.45);
  }
  if (id === "landcover_ice" || id === "landcover_sand") setPaint(layer, "fill-color", "#2a333c");
  if (id === "landuse_residential") setPaint(layer, "fill-color", MAP_THEME.landAlt);
  if (id.startsWith("landuse_")) setPaint(layer, "fill-color", MAP_THEME.landAlt);
  if (id === "water") setPaint(layer, "fill-color", MAP_THEME.water);
  // waterway_line_label is a symbol layer. Painting line-color on it
  // makes MapLibre reject the whole style and the map stays blank.
  if (id.startsWith("waterway") && layer.type === "line") {
    setPaint(layer, "line-color", MAP_THEME.waterway);
  }
  if (id.startsWith("aeroway")) {
    if (layer.type === "fill") setPaint(layer, "fill-color", "#222c36");
    else if (layer.type === "line") setPaint(layer, "line-color", "#3a4652");
  }
  if (id === "building") {
    setPaint(layer, "fill-color", MAP_THEME.building);
    setPaint(layer, "fill-outline-color", "#1a232c");
  }
  if (id === "building-3d") {
    setPaint(layer, "fill-extrusion-color", MAP_THEME.building3d);
    setPaint(layer, "fill-extrusion-opacity", 0.72);
  }
  if (id.startsWith("boundary")) setPaint(layer, "line-color", MAP_THEME.boundary);
}

function recolorRoads(layer) {
  const id = layer.id;
  if (id.includes("motorway")) {
    paintRoad(
      layer,
      MAP_THEME.motorway,
      MAP_THEME.motorwayCasing,
      id.includes("casing") ? "motorwayCasing" : "motorway"
    );
    return;
  }
  if (id.includes("trunk") && !id.includes("primary")) {
    paintRoad(layer, MAP_THEME.trunk, MAP_THEME.trunkCasing, id.includes("casing") ? "trunkCasing" : "trunk");
    return;
  }
  if (id.includes("trunk_primary") || (id.includes("primary") && !id.includes("trunk"))) {
    paintRoad(
      layer,
      MAP_THEME.primary,
      MAP_THEME.primaryCasing,
      id.includes("casing") ? "primaryCasing" : "primary"
    );
    return;
  }
  if (id.includes("secondary") || id.includes("link")) {
    paintRoad(
      layer,
      MAP_THEME.secondary,
      MAP_THEME.secondaryCasing,
      id.includes("casing") ? "secondaryCasing" : "secondary"
    );
    return;
  }
  if (id.includes("minor") || id.includes("street")) {
    paintRoad(layer, MAP_THEME.minor, MAP_THEME.minorCasing, id.includes("casing") ? "minorCasing" : "minor");
    return;
  }
  if (id.includes("service") || id.includes("track")) {
    paintRoad(layer, MAP_THEME.service, MAP_THEME.minorCasing, 0.9);
    return;
  }
  if (id.includes("path") || id.includes("pedestrian")) {
    setPaint(layer, "line-color", MAP_THEME.path);
    return;
  }
  if (id.includes("rail")) setPaint(layer, "line-color", MAP_THEME.rail);
}

function recolorLabels(layer) {
  if (layer.type !== "symbol") return;
  const paint = layer.paint || {};
  const layout = layer.layout || {};
  if (paint["text-color"] != null || layout["text-field"]) {
    setPaint(layer, "text-color", MAP_THEME.label);
    setPaint(layer, "text-halo-color", MAP_THEME.halo);
    setPaint(layer, "text-halo-width", 1.4);
    setPaint(layer, "text-halo-blur", 0.4);
  }
  if (layer.id.startsWith("highway-shield") || layer.id === "road_shield_us") {
    layout["symbol-spacing"] = 280;
    layout["icon-padding"] = 4;
    layout["text-padding"] = 4;
    layer.layout = layout;
    setPaint(layer, "text-color", "#1a1202");
    setPaint(layer, "text-halo-width", 0);
  }
  if (layer.id.startsWith("highway-name")) {
    layout["symbol-spacing"] = 320;
    layout["text-padding"] = 6;
    layer.layout = layout;
    if (layer.id === "highway-name-motorway") setPaint(layer, "text-color", "#f6e2b3");
    if (layer.id === "highway-name-major") setPaint(layer, "text-color", "#e4edf5");
    if (layer.id === "highway-name-minor") {
      layer.minzoom = Math.max(layer.minzoom || 0, 15);
      setPaint(layer, "text-color", MAP_THEME.labelMuted);
    }
  }
  if (layer.id.startsWith("water")) {
    setPaint(layer, "text-color", "#8fb4c9");
    setPaint(layer, "text-halo-color", MAP_THEME.halo);
  }
}

// Recolor a downloaded Liberty style in place and return it.
export function applyCommercialGpsStyle(style) {
  if (!style || !Array.isArray(style.layers)) {
    throw new Error("Map style is missing layers.");
  }
  splitTrunkFromPrimary(style);
  addMotorwayNames(style);

  // Random shop POIs fight the truck markers. Keep transit labels.
  style.layers = style.layers.filter((layer) => !/^poi_r/.test(layer.id));

  for (const layer of style.layers) {
    recolorLand(layer);
    if (
      layer.type === "line" &&
      (layer.id.startsWith("road_") ||
        layer.id.startsWith("bridge_") ||
        layer.id.startsWith("tunnel_") ||
        layer.id.startsWith("highway_"))
    ) {
      recolorRoads(layer);
    }
    recolorLabels(layer);
  }
  return style;
}

export function roadPaintFor(style, layerId) {
  const layer = findLayer(style, layerId);
  return layer?.paint?.["line-color"] || null;
}

export function roadWidthAt(style, layerId, zoom) {
  const layer = findLayer(style, layerId);
  const width = layer?.paint?.["line-width"];
  if (typeof width === "number") return width;
  if (!Array.isArray(width) || width[0] !== "interpolate") return null;
  let last = null;
  for (let i = 3; i < width.length; i += 2) {
    if (width[i] <= zoom) last = width[i + 1];
  }
  return last;
}
