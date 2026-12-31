// Light commercial-GPS map style, modeled on Hammer's default layer.
//
// The app still downloads the free OpenFreeMap Liberty vector style
// (no API key). This file recolors those layers in code so the map
// stays smooth and simple: pale land, soft water, thin streets, and
// just enough road hierarchy for a driver to read at a glance.
//
// Liberty is the starting point because it already has US interstate
// shields, US highway shields, and street-name layers.

export const MAP_THEME = {
  land: "#f3f0e8",
  landAlt: "#e9e4d8",
  park: "#d7ebc4",
  wood: "#c5e0b4",
  water: "#a9d4f2",
  waterway: "#8ec4ea",
  building: "#ebe6dc",
  building3d: "#e2dcd0",
  boundary: "#d0c8ba",
  label: "#3a4038",
  labelMuted: "#667066",
  halo: "#ffffff",
  motorway: "#7a5fbf",
  motorwayCasing: "#5c4696",
  trunk: "#8d74cc",
  trunkCasing: "#6d58a8",
  primary: "#ffffff",
  primaryCasing: "#c3ccd4",
  secondary: "#ffffff",
  secondaryCasing: "#cdd5dc",
  minor: "#ffffff",
  minorCasing: "#d5dce2",
  service: "#f7f8f6",
  path: "#c5ced6",
  rail: "#c0c8d0",
};

export const NIGHT_THEME = {
  land: "#3a4654",
  landAlt: "#445160",
  park: "#3d5a4c",
  wood: "#355246",
  water: "#2a4d66",
  waterway: "#35607a",
  building: "#4a5866",
  building3d: "#556474",
  boundary: "#6d7d8c",
  label: "#f4f7fa",
  labelMuted: "#d5dee6",
  halo: "#24303a",
  motorway: "#c4b4f5",
  motorwayCasing: "#8d78d4",
  trunk: "#cbbdf6",
  trunkCasing: "#9484d4",
  primary: "#e4ebf1",
  primaryCasing: "#6d7c8a",
  secondary: "#c5d0da",
  secondaryCasing: "#5c6b78",
  minor: "#aebbc6",
  minorCasing: "#52606c",
  service: "#8b99a6",
  path: "#8b99a6",
  rail: "#7d8b98",
};

let activeTheme = MAP_THEME;

// Hammer-style guidance line: a precise blue stroke that stays on
// the road so the pavement, ramps, and lane geometry remain visible.
export const ROUTE_STYLE = {
  glow: "#1a73e8",
  glowWidth: 10,
  glowOpacity: 0.18,
  glowBlur: 0.6,
  casing: "#ffffff",
  casingWidth: 8,
  fill: "#1a73e8",
  fillWidth: 5,
  dash: "#d2e3fc",
  dashWidth: 1.4,
  traveled: "#9aa6b2",
};

// Close driving zoom still needs a readable line, but not one that
// covers the whole freeway the way a thick glow would.
export const ROUTE_WIDTHS = {
  glow: ["interpolate", ["linear"], ["zoom"], 10, 9, 14, 12, 17, 16, 20, 18],
  casing: ["interpolate", ["linear"], ["zoom"], 10, 7, 14, 9.5, 17, 12.5, 20, 14],
  fill: ["interpolate", ["linear"], ["zoom"], 10, 3.4, 14, 5.6, 17, 9.2, 20, 11],
  dash: ["interpolate", ["linear"], ["zoom"], 10, 1, 17, 1.6, 20, 2],
  traveled: ["interpolate", ["linear"], ["zoom"], 10, 3, 14, 4, 17, 5.5, 20, 7],
};

export const ROAD_HIERARCHY = [
  { id: "motorway", fill: activeTheme.motorway, casing: activeTheme.motorwayCasing, widthFactor: 1.38 },
  { id: "trunk", fill: activeTheme.trunk, casing: activeTheme.trunkCasing, widthFactor: 1.24 },
  { id: "primary", fill: activeTheme.primary, casing: activeTheme.primaryCasing, widthFactor: 1.12 },
  { id: "secondary", fill: activeTheme.secondary, casing: activeTheme.secondaryCasing, widthFactor: 1.04 },
  { id: "minor", fill: activeTheme.minor, casing: activeTheme.minorCasing, widthFactor: 0.92 },
];

export const STYLE_LAYER_IDS = {
  shields: ["highway-shield-us-interstate", "road_shield_us", "highway-shield-non-us"],
  roadNames: ["highway-name-motorway", "highway-name-major", "highway-name-minor"],
};

// A blank light canvas used while the vector style downloads, and as
// a last-ditch fallback if that download fails.
export function darkPlaceholderStyle() {
  return {
    version: 8,
    sources: {},
    layers: [{ id: "background", type: "background", paint: { "background-color": activeTheme.land } }],
  };
}

export function satelliteStyle(tileUrl, attribution, roadsUrl, placesUrl) {
  return {
    version: 8,
    sources: {
      satellite: {
        type: "raster",
        tiles: [tileUrl],
        tileSize: 256,
        attribution,
        maxzoom: 19,
      },
      satelliteRoads: {
        type: "raster",
        tiles: [roadsUrl],
        tileSize: 256,
        maxzoom: 19,
      },
      satellitePlaces: {
        type: "raster",
        tiles: [placesUrl],
        tileSize: 256,
        maxzoom: 19,
      },
    },
    layers: [
      { id: "background", type: "background", paint: { "background-color": "#0c1216" } },
      {
        id: "satellite",
        type: "raster",
        source: "satellite",
        paint: {
          "raster-contrast": 0.06,
          "raster-saturation": 0.04,
          "raster-brightness-min": 0,
          "raster-brightness-max": 1,
          "raster-fade-duration": 0,
          "raster-resampling": "linear",
        },
      },
      {
        id: "satellite-roads",
        type: "raster",
        source: "satelliteRoads",
        paint: { "raster-opacity": 0.72, "raster-fade-duration": 0 },
      },
      {
        id: "satellite-places",
        type: "raster",
        source: "satellitePlaces",
        paint: { "raster-opacity": 0.78, "raster-fade-duration": 0 },
      },
    ],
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
      { id: "background", type: "background", paint: { "background-color": activeTheme.land } },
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
  motorway: ["interpolate", ["exponential", 1.2], ["zoom"], 5, 1.1, 8, 2.6, 12, 4.8, 16, 9.2, 20, 20],
  motorwayCasing: ["interpolate", ["exponential", 1.2], ["zoom"], 5, 1.7, 8, 3.4, 12, 6.2, 16, 11.4, 20, 23],
  trunk: ["interpolate", ["exponential", 1.2], ["zoom"], 6, 0.9, 10, 2.4, 14, 5.4, 20, 17],
  trunkCasing: ["interpolate", ["exponential", 1.2], ["zoom"], 6, 1.4, 10, 3.2, 14, 6.8, 20, 20],
  primary: ["interpolate", ["exponential", 1.2], ["zoom"], 7, 0.8, 11, 2.0, 14, 4.4, 20, 15],
  primaryCasing: ["interpolate", ["exponential", 1.2], ["zoom"], 7, 1.3, 11, 2.8, 14, 5.6, 20, 18],
  secondary: ["interpolate", ["exponential", 1.2], ["zoom"], 8, 0.5, 12, 1.4, 14, 2.8, 20, 12],
  secondaryCasing: ["interpolate", ["exponential", 1.2], ["zoom"], 8, 0.9, 12, 2.0, 14, 3.6, 20, 14],
  minor: ["interpolate", ["exponential", 1.2], ["zoom"], 13, 0.3, 14, 1.2, 16, 2.4, 20, 10],
  minorCasing: ["interpolate", ["exponential", 1.2], ["zoom"], 13, 0.6, 14, 1.7, 16, 3.2, 20, 12],
};

function paintRoad(layer, fill, casing, widthKey) {
  if (!layer) return;
  layer.layout = layer.layout || {};
  layer.layout["line-cap"] = "round";
  layer.layout["line-join"] = "round";
  const widths = ROAD_WIDTHS[widthKey];
  if (widths) setPaint(layer, "line-width", widths);
  else if (layer.paint?.["line-width"]) {
    setPaint(layer, "line-width", scaleWidth(layer.paint["line-width"], 0.86));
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
  if (id === "background") setPaint(layer, "background-color", activeTheme.land);
  if (id === "natural_earth") {
    // Soft shaded relief, strongest when the map is zoomed out.
    // Close driving zooms fade it so the road stays the brightest thing.
    setPaint(layer, "raster-opacity", ["interpolate", ["linear"], ["zoom"], 4, 0.42, 8, 0.28, 12, 0.12, 15, 0]);
    setPaint(layer, "raster-saturation", -0.35);
    setPaint(layer, "raster-contrast", 0.08);
    setPaint(layer, "raster-brightness-min", activeTheme === NIGHT_THEME ? 0.15 : 0.35);
  }
  // Parks, woods, grass, and reservations blend into the land.
  // Lakes stay blue, with no outline around the water.
  if (
    id === "park" ||
    id === "landuse_pitch" ||
    id === "landuse_track" ||
    id === "landcover_wood" ||
    id === "landcover_grass" ||
    id === "landcover_wetland" ||
    id === "landcover_ice" ||
    id === "landcover_sand" ||
    id.startsWith("landuse_")
  ) {
    setPaint(layer, "fill-color", activeTheme.land);
    setPaint(layer, "fill-opacity", 1);
    setPaint(layer, "fill-outline-color", activeTheme.land);
    if (layer.paint?.["fill-pattern"]) delete layer.paint["fill-pattern"];
  }
  if (id === "park_outline") {
    layer.layout = layer.layout || {};
    layer.layout.visibility = "none";
  }
  if (id === "water") {
    setPaint(layer, "fill-color", activeTheme.water);
    setPaint(layer, "fill-outline-color", activeTheme.water);
    setPaint(layer, "fill-antialias", false);
  }
  // waterway_line_label is a symbol layer. Painting line-color on it
  // makes MapLibre reject the whole style and the map stays blank.
  if (id.startsWith("waterway") && layer.type === "line") {
    setPaint(layer, "line-color", activeTheme.waterway);
  }
  if (id.startsWith("aeroway")) {
    if (layer.type === "fill") setPaint(layer, "fill-color", "#e6eaee");
    else if (layer.type === "line") setPaint(layer, "line-color", "#c5ced6");
  }
  if (id === "building") {
    setPaint(layer, "fill-color", activeTheme.building);
    setPaint(layer, "fill-outline-color", activeTheme.building);
    setPaint(layer, "fill-opacity", 0.55);
  }
  if (id === "building-3d" || layer.type === "fill-extrusion") {
    // Translucent extrusions look like ghost towers sitting on the
    // road. Keep flat building footprints, and hide the 3D blocks.
    layer.layout = layer.layout || {};
    layer.layout.visibility = "none";
    setPaint(layer, "fill-extrusion-opacity", 0);
  }
  if (id.startsWith("boundary")) setPaint(layer, "line-color", activeTheme.boundary);
}

function recolorRoads(layer) {
  const id = layer.id;
  if (id.includes("motorway")) {
    paintRoad(
      layer,
      activeTheme.motorway,
      activeTheme.motorwayCasing,
      id.includes("casing") ? "motorwayCasing" : "motorway"
    );
    return;
  }
  if (id.includes("trunk") && !id.includes("primary")) {
    paintRoad(layer, activeTheme.trunk, activeTheme.trunkCasing, id.includes("casing") ? "trunkCasing" : "trunk");
    return;
  }
  if (id.includes("trunk_primary") || (id.includes("primary") && !id.includes("trunk"))) {
    paintRoad(
      layer,
      activeTheme.primary,
      activeTheme.primaryCasing,
      id.includes("casing") ? "primaryCasing" : "primary"
    );
    return;
  }
  if (id.includes("link") || id.includes("ramp")) {
    // Ramps stay the highway color so a junction reads as one road,
    // not a thin side street peeling off the interstate.
    paintRoad(
      layer,
      activeTheme.motorway,
      activeTheme.motorwayCasing,
      id.includes("casing") ? "motorwayCasing" : "motorway"
    );
    if (layer.paint?.["line-width"]) setPaint(layer, "line-width", scaleWidth(layer.paint["line-width"], 0.72));
    return;
  }
  if (id.startsWith("bridge_") && id.includes("casing")) {
    setPaint(layer, "line-color", activeTheme.motorwayCasing);
    setPaint(layer, "line-opacity", 0.95);
  }
  if (id.includes("secondary")) {
    paintRoad(
      layer,
      activeTheme.secondary,
      activeTheme.secondaryCasing,
      id.includes("casing") ? "secondaryCasing" : "secondary"
    );
    return;
  }
  if (id.includes("minor") || id.includes("street")) {
    paintRoad(layer, activeTheme.minor, activeTheme.minorCasing, id.includes("casing") ? "minorCasing" : "minor");
    return;
  }
  if (id.includes("service") || id.includes("track")) {
    paintRoad(layer, activeTheme.service, activeTheme.minorCasing, 0.9);
    return;
  }
  if (id.includes("path") || id.includes("pedestrian")) {
    setPaint(layer, "line-color", activeTheme.path);
    return;
  }
  if (id.includes("rail")) {
    setPaint(layer, "line-color", activeTheme.rail);
    if (id.includes("hatching")) setPaint(layer, "line-opacity", 0.35);
  }
}

function recolorLabels(layer) {
  if (layer.type !== "symbol") return;
  const paint = layer.paint || {};
  const layout = layer.layout || {};
  if (paint["text-color"] != null || layout["text-field"]) {
    setPaint(layer, "text-color", activeTheme.label);
    setPaint(layer, "text-halo-color", activeTheme.halo);
    setPaint(layer, "text-halo-width", 1.6);
    setPaint(layer, "text-halo-blur", 0.2);
  }
  if (layer.id.startsWith("highway-shield") || layer.id === "road_shield_us") {
    layout["symbol-spacing"] = 340;
    layout["icon-padding"] = 6;
    layout["text-padding"] = 6;
    layer.layout = layout;
    setPaint(layer, "text-color", "#1a1202");
    setPaint(layer, "text-halo-width", 0);
  }
  if (layer.id.startsWith("highway-name")) {
    layout["symbol-spacing"] = 380;
    layout["text-padding"] = 8;
    layer.layout = layout;
    if (layer.id === "highway-name-motorway") setPaint(layer, "text-color", "#4a3f78");
    if (layer.id === "highway-name-major") setPaint(layer, "text-color", activeTheme.label);
    if (layer.id === "highway-name-minor") {
      layer.minzoom = Math.max(layer.minzoom || 0, 15.5);
      setPaint(layer, "text-color", activeTheme.labelMuted);
    }
  }
  if (layer.id.startsWith("water")) {
    setPaint(layer, "text-color", "#4d86b5");
    setPaint(layer, "text-halo-color", activeTheme.halo);
  }
  if (layer.id.startsWith("place_")) {
    setPaint(layer, "text-color", "#4a5560");
    setPaint(layer, "text-halo-color", activeTheme.halo);
  }
}

// Recolor a downloaded Liberty style in place and return it.
export function applyCommercialGpsStyle(style, { night = false } = {}) {
  if (!style || !Array.isArray(style.layers)) {
    throw new Error("Map style is missing layers.");
  }
  activeTheme = night ? NIGHT_THEME : MAP_THEME;
  splitTrunkFromPrimary(style);
  addMotorwayNames(style);

  // Shop POIs and house numbers fight the truck markers. Keep road
  // names, shields, and city labels so the map stays simple.
  style.layers = style.layers.filter((layer) => {
    if (/^poi_r/.test(layer.id) || layer.id === "housenumber") return false;
    // This pattern is a diagonal hatch on every road-area polygon.
    // It reads as noise on the pavement, especially in the 3D cab view.
    if (layer.id === "road_area_pattern" || layer.id.includes("hatching")) return false;
    return true;
  });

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
