// Leaflet map setup and the colored markers.
// Leaflet is loaded by a plain script tag in index.html and shows
// up here as the global `L`. No build step, no import.

import { TILE_ATTRIBUTION, TILE_URL } from "./config.js";
import { categoryById } from "./categories.js";
import { escapeHtml, metersBetween } from "./places.js";

export function createMap(element, view) {
  if (typeof L === "undefined") {
    throw new Error("Leaflet did not load. Check the script tag in index.html.");
  }
  const map = L.map(element, {
    zoomControl: false,
    attributionControl: true,
    minZoom: 4,
    maxZoom: 19,
  });
  L.tileLayer(TILE_URL, {
    maxZoom: 19,
    attribution: TILE_ATTRIBUTION,
  }).addTo(map);
  L.control.zoom({ position: "topright" }).addTo(map);
  map.setView([view.lat, view.lng], view.zoom);
  return map;
}

export function boundsToBbox(bounds) {
  return {
    south: bounds.getSouth(),
    west: bounds.getWest(),
    north: bounds.getNorth(),
    east: bounds.getEast(),
  };
}

// Route line, start/end pins, and the driver arrow. Kept on their
// own layer so place dots can still be drawn and tapped.
export function createRouteLayer(map) {
  const group = L.layerGroup().addTo(map);
  let line = null;
  let driver = null;

  function clear() {
    group.clearLayers();
    line = null;
    driver = null;
  }

  function show(route) {
    group.clearLayers();
    driver = null;
    const latlngs = route.coordinates.map((point) => [point.lat, point.lon]);
    L.polyline(latlngs, {
      color: "#142033",
      weight: 10,
      opacity: 0.35,
      lineJoin: "round",
    }).addTo(group);
    line = L.polyline(latlngs, {
      color: "#f0a202",
      weight: 6,
      opacity: 0.95,
      lineJoin: "round",
    }).addTo(group);
    L.marker(latlngs[0], {
      icon: endIcon("A", "#1f7a4d"),
      keyboard: false,
      zIndexOffset: 600,
    }).addTo(group);
    L.marker(latlngs[latlngs.length - 1], {
      icon: endIcon("B", "#b42318"),
      keyboard: false,
      zIndexOffset: 600,
    }).addTo(group);
  }

  function fit() {
    if (!line) return;
    map.fitBounds(line.getBounds(), {
      paddingTopLeft: [48, 120],
      paddingBottomRight: [48, 160],
      maxZoom: 14,
    });
  }

  function setDriver(lat, lon, heading) {
    const rotation = Number.isFinite(heading) ? heading : 0;
    if (!driver) {
      driver = L.marker([lat, lon], {
        icon: driverIcon(rotation),
        keyboard: false,
        zIndexOffset: 800,
      }).addTo(group);
      return;
    }
    driver.setLatLng([lat, lon]);
    driver.setIcon(driverIcon(rotation));
  }

  function hideDriver() {
    if (!driver) return;
    group.removeLayer(driver);
    driver = null;
  }

  return { show, fit, clear, setDriver, hideDriver };
}

function endIcon(letter, color) {
  return L.divIcon({
    className: "pin-wrap",
    html: `<span class="route-end" style="background:${color}">${letter}</span>`,
    iconSize: [28, 28],
    iconAnchor: [14, 14],
  });
}

function driverIcon(heading) {
  return L.divIcon({
    className: "pin-wrap",
    html: `<span class="driver-arrow" style="transform:rotate(${heading}deg)"></span>`,
    iconSize: [28, 28],
    iconAnchor: [14, 14],
  });
}

export function renderMarkers(layer, places, selectedId, onSelect) {
  layer.clearLayers();
  const drawn = [];
  for (const place of places) {
    const category = categoryById(place.category);
    if (!category) continue;
    const [lat, lon] = spreadOut(place, drawn);
    drawn.push({ lat, lon });
    const marker = L.marker([lat, lon], {
      icon: pinIcon(category, place, selectedId),
      keyboard: true,
      title: formatTitle(place),
      // Truck stops and parking sit above the crowd of fuel pins.
      zIndexOffset: category.id === "truck_stop" ? 400 : category.id === "parking" ? 250 : 0,
    });
    marker.on("click", (event) => {
      L.DomEvent.stopPropagation(event);
      onSelect(place);
    });
    marker.addTo(layer);
  }
}

function formatTitle(place) {
  return place.tags.name || place.tags.brand || place.tags.operator || "Place";
}

// Two different kinds of pin (a truck stop and its parking lot)
// are often on the exact same coordinate. Nudge the later one
// north a little so both can be tapped.
function spreadOut(place, drawn) {
  let lat = place.lat;
  let lon = place.lon;
  let guard = 0;
  while (drawn.some((other) => metersBetween({ lat, lon }, other) < 18) && guard < 4) {
    lat += 0.00018;
    guard += 1;
  }
  return [lat, lon];
}

function pinIcon(category, place, selectedId) {
  const selected = place.id === selectedId ? " is-selected" : "";
  const size = category.id === "truck_stop" ? 48 : 42;
  const inner = category.glyph.startsWith("<")
    ? category.glyph
    : `<span class="pin-letter">${category.glyph}</span>`;
  return L.divIcon({
    className: "pin-wrap",
    html: `<span class="pin${selected}" style="width:${size}px;height:${size}px;background:${category.color};color:${category.ink}" title="${escapeHtml(formatTitle(place))}">${inner}</span>`,
    iconSize: [size, size],
    iconAnchor: [size / 2, size / 2],
  });
}
