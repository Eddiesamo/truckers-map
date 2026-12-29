// Map renderer. Prefers MapLibre GL JS so navigation can tilt and
// rotate in 3D. If WebGL is missing, falls back to the flat Leaflet
// map that shipped with the first version. Both engines expose the
// same small API so app.js and nav-ui.js do not care which one loaded.
//
// MapLibre and Leaflet are loaded by plain script tags in index.html
// and show up here as globals. No build step.

import {
  MAPLIBRE_STYLE_URL,
  NAV_POV_PITCH,
  NAV_POV_ZOOM,
  TILE_ATTRIBUTION,
  TILE_URL,
} from "./config.js";
import { categoryById } from "./categories.js";
import { escapeHtml, metersBetween } from "./places.js";

export function createMap(element, view) {
  if (canUseMapLibre()) return createMapLibreMap(element, view);
  return createLeafletMap(element, view);
}

export function canUseMapLibre() {
  if (typeof maplibregl === "undefined") return false;
  try {
    const canvas = document.createElement("canvas");
    return Boolean(canvas.getContext("webgl") || canvas.getContext("experimental-webgl"));
  } catch {
    return false;
  }
}

export function boundsToBbox(bounds) {
  return {
    south: bounds.getSouth(),
    west: bounds.getWest(),
    north: bounds.getNorth(),
    east: bounds.getEast(),
  };
}

export function createMarkerLayer(map) {
  return map.createMarkerLayer();
}

export function createRouteLayer(map) {
  return map.createRouteLayer();
}

export function renderMarkers(layer, places, selectedId, onSelect) {
  layer.setPlaces(places, selectedId, onSelect);
}

function wrapBounds(south, west, north, east) {
  return {
    getSouth: () => south,
    getWest: () => west,
    getNorth: () => north,
    getEast: () => east,
    pad(ratio) {
      const lat = (north - south) * ratio;
      const lon = (east - west) * ratio;
      return wrapBounds(south - lat, west - lon, north + lat, east + lon);
    },
    contains(latlng) {
      const lat = Array.isArray(latlng) ? latlng[0] : latlng.lat;
      const lon = Array.isArray(latlng) ? latlng[1] : latlng.lon ?? latlng.lng;
      return lat >= south && lat <= north && lon >= west && lon <= east;
    },
  };
}

function rasterStyle() {
  return {
    version: 8,
    sources: {
      osm: {
        type: "raster",
        tiles: [TILE_URL],
        tileSize: 256,
        attribution: TILE_ATTRIBUTION,
        maxzoom: 19,
      },
    },
    layers: [{ id: "osm", type: "raster", source: "osm" }],
  };
}

function createMapLibreMap(element, view) {
  const listeners = { moveend: [], click: [], dragstart: [], zoomend: [], locationerror: [] };
  const gl = new maplibregl.Map({
    container: element,
    style: MAPLIBRE_STYLE_URL,
    center: [view.lng, view.lat],
    zoom: view.zoom,
    pitch: 0,
    bearing: 0,
    maxPitch: 70,
    attributionControl: true,
  });
  gl.addControl(new maplibregl.NavigationControl({ showCompass: false, visualizePitch: false }), "top-right");

  let ready = false;
  const pending = [];
  // MapLibre also fires drag/zoom events when the 3D camera eases
  // on its own. Remember the last real finger, mouse, or wheel so
  // navigation can tell a driver gesture from a follow-camera move.
  let lastUserGesture = 0;
  function markUserGesture() {
    lastUserGesture = Date.now();
  }
  element.addEventListener("pointerdown", markUserGesture);
  element.addEventListener("wheel", markUserGesture, { passive: true });
  element.addEventListener("touchstart", markUserGesture, { passive: true });

  function whenReady(fn) {
    if (ready) fn();
    else pending.push(fn);
  }
  function emit(name, payload) {
    for (const fn of listeners[name] || []) fn(payload);
  }

  gl.on("load", () => {
    ready = true;
    pending.splice(0).forEach((fn) => fn());
    emit("moveend");
  });
  gl.on("moveend", (event) => emit("moveend", event));
  gl.on("click", (event) => emit("click", event));
  gl.on("dragstart", (event) => emit("dragstart", event));
  gl.on("zoomend", (event) => emit("zoomend", event));
  gl.on("error", (event) => {
    const message = String(event?.error?.message || event?.error || "");
    if (/style|Failed to fetch|AJAX/i.test(message) && gl.getStyle()?.sprite !== undefined) {
      // OpenFreeMap is free and needs no key. If that style server
      // fails, keep going with plain OpenStreetMap picture tiles.
      try {
        gl.setStyle(rasterStyle());
      } catch {
        // Leave the last good style on screen.
      }
    }
  });

  const api = {
    engine: "maplibre",
    supports3d: true,
    on(name, fn) {
      if (!listeners[name]) listeners[name] = [];
      listeners[name].push(fn);
      return api;
    },
    getZoom() {
      return gl.getZoom();
    },
    getPitch() {
      return gl.getPitch();
    },
    getBearing() {
      return gl.getBearing();
    },
    hadUserGesture() {
      return Date.now() - lastUserGesture < 900;
    },
    getBounds() {
      if (!ready) {
        const span = 0.08;
        return wrapBounds(view.lat - span, view.lng - span, view.lat + span, view.lng + span);
      }
      const bounds = gl.getBounds();
      return wrapBounds(bounds.getSouth(), bounds.getWest(), bounds.getNorth(), bounds.getEast());
    },
    setView(latlng, zoom, options = {}) {
      const camera = {
        center: [latlng[1], latlng[0]],
        zoom: zoom ?? gl.getZoom(),
        pitch: options.pitch ?? 0,
        bearing: options.bearing ?? 0,
        offset: options.offset || [0, 0],
        duration: options.animate === false ? 0 : 550,
      };
      whenReady(() => gl.easeTo(camera));
    },
    flyTo(latlng, zoom) {
      api.setView(latlng, zoom, { animate: true, pitch: 0, bearing: 0 });
    },
    setPov(lat, lon, heading, options = {}) {
      const height = element.clientHeight || 640;
      const camera = {
        center: [lon, lat],
        zoom: NAV_POV_ZOOM,
        pitch: NAV_POV_PITCH,
        bearing: Number.isFinite(heading) ? heading : 0,
        // Push the camera center down so the truck sits in the
        // lower third, looking forward up the road.
        offset: [0, Math.round(height * 0.22)],
      };
      whenReady(() => {
        // Follow ticks jump so the camera stays locked on the truck.
        // Entering 3D POV eases so Overview → driving feels smooth.
        if (options.animate === false) gl.jumpTo(camera);
        else gl.easeTo({ ...camera, duration: 700 });
      });
    },
    fitRoute(coordinates) {
      if (!coordinates?.length) return;
      whenReady(() => {
        const bounds = new maplibregl.LngLatBounds();
        for (const point of coordinates) bounds.extend([point.lon, point.lat]);
        gl.fitBounds(bounds, {
          padding: { top: 120, bottom: 170, left: 48, right: 48 },
          maxZoom: 14,
          pitch: 0,
          bearing: 0,
          duration: 700,
        });
      });
    },
    locate({ setView = false, maxZoom = 14 } = {}) {
      if (!navigator.geolocation) {
        emit("locationerror");
        return;
      }
      navigator.geolocation.getCurrentPosition(
        (position) => {
          if (setView) {
            api.flyTo([position.coords.latitude, position.coords.longitude], maxZoom);
          }
        },
        () => emit("locationerror"),
        { enableHighAccuracy: true, timeout: 12000 }
      );
    },
    createMarkerLayer() {
      return createGlMarkerLayer(gl, whenReady);
    },
    createRouteLayer() {
      return createGlRouteLayer(gl, whenReady, api);
    },
  };
  return api;
}

function createGlMarkerLayer(gl, whenReady) {
  let markers = [];
  return {
    setPlaces(places, selectedId, onSelect) {
      whenReady(() => {
        for (const marker of markers) marker.remove();
        markers = [];
        const drawn = [];
        for (const place of places) {
          const category = categoryById(place.category);
          if (!category) continue;
          const [lat, lon] = spreadOut(place, drawn);
          drawn.push({ lat, lon });
          const el = pinElement(category, place, selectedId);
          el.addEventListener("click", (event) => {
            event.stopPropagation();
            onSelect(place);
          });
          const marker = new maplibregl.Marker({ element: el, anchor: "center" })
            .setLngLat([lon, lat])
            .addTo(gl);
          markers.push(marker);
        }
      });
    },
  };
}

function createGlRouteLayer(gl, whenReady, api) {
  let driver = null;
  let routeCoords = [];

  function ensureLayers() {
    if (gl.getSource("route-line")) return;
    gl.addSource("route-line", {
      type: "geojson",
      data: emptyLine(),
    });
    gl.addLayer({
      id: "route-casing",
      type: "line",
      source: "route-line",
      paint: {
        "line-color": "#4c1d95",
        "line-width": 12,
        "line-opacity": 0.55,
      },
      layout: { "line-cap": "round", "line-join": "round" },
    });
    gl.addLayer({
      id: "route-fill",
      type: "line",
      source: "route-line",
      paint: {
        "line-color": "#d946ef",
        "line-width": 7,
        "line-opacity": 0.95,
      },
      layout: { "line-cap": "round", "line-join": "round" },
    });
  }

  function emptyLine() {
    return { type: "Feature", geometry: { type: "LineString", coordinates: [] } };
  }

  function lineData(coordinates) {
    return {
      type: "Feature",
      geometry: {
        type: "LineString",
        coordinates: coordinates.map((point) => [point.lon, point.lat]),
      },
    };
  }

  return {
    show(route) {
      routeCoords = route.coordinates || [];
      whenReady(() => {
        ensureLayers();
        gl.getSource("route-line").setData(lineData(routeCoords));
      });
    },
    fit() {
      api.fitRoute(routeCoords);
    },
    clear() {
      routeCoords = [];
      whenReady(() => {
        if (gl.getSource("route-line")) gl.getSource("route-line").setData(emptyLine());
      });
      this.hideDriver();
    },
    setDriver(lat, lon, heading, options = {}) {
      whenReady(() => {
        const pov = Boolean(options.pov);
        if (!driver) {
          const el = document.createElement("div");
          el.className = "driver-marker";
          el.innerHTML = `<span class="driver-arrow"></span>`;
          driver = new maplibregl.Marker({
            element: el,
            anchor: "center",
            rotationAlignment: pov ? "viewport" : "map",
            pitchAlignment: "viewport",
          })
            .setLngLat([lon, lat])
            .addTo(gl);
        }
        driver.setLngLat([lon, lat]);
        driver.setRotationAlignment(pov ? "viewport" : "map");
        // In 3D POV the map itself turns, so the arrow stays pointing
        // up the screen. In Overview the arrow turns with the truck.
        driver.setRotation(pov ? 0 : Number.isFinite(heading) ? heading : 0);
        driver.getElement().classList.toggle("is-pov", pov);
      });
    },
    hideDriver() {
      if (!driver) return;
      driver.remove();
      driver = null;
    },
  };
}

function createLeafletMap(element, view) {
  if (typeof L === "undefined") {
    throw new Error("Neither MapLibre nor Leaflet could start the map.");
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

  const api = {
    engine: "leaflet",
    supports3d: false,
    on(name, fn) {
      map.on(name, fn);
      return api;
    },
    getZoom() {
      return map.getZoom();
    },
    getPitch() {
      return 0;
    },
    getBearing() {
      return 0;
    },
    getBounds() {
      const bounds = map.getBounds();
      const wrapped = wrapBounds(bounds.getSouth(), bounds.getWest(), bounds.getNorth(), bounds.getEast());
      wrapped.pad = (ratio) => {
        const padded = bounds.pad(ratio);
        return wrapBounds(padded.getSouth(), padded.getWest(), padded.getNorth(), padded.getEast());
      };
      wrapped.contains = (latlng) => bounds.contains(latlng);
      return wrapped;
    },
    setView(latlng, zoom) {
      map.setView(latlng, zoom ?? map.getZoom());
    },
    flyTo(latlng, zoom) {
      map.flyTo(latlng, zoom);
    },
    hadUserGesture() {
      return true;
    },
    setPov(lat, lon) {
      map.setView([lat, lon], Math.max(map.getZoom(), 16));
    },
    fitRoute(coordinates) {
      if (!coordinates?.length) return;
      const latlngs = coordinates.map((point) => [point.lat, point.lon]);
      map.fitBounds(latlngs, {
        paddingTopLeft: [48, 120],
        paddingBottomRight: [48, 160],
        maxZoom: 14,
      });
    },
    locate(options) {
      map.locate(options);
    },
    createMarkerLayer() {
      const group = L.layerGroup().addTo(map);
      return {
        setPlaces(places, selectedId, onSelect) {
          renderLeafletMarkers(group, places, selectedId, onSelect);
        },
      };
    },
    createRouteLayer() {
      return createLeafletRouteLayer(map);
    },
  };
  map.on("locationerror", () => {
    // app.js listens through api.on("locationerror").
  });
  const originalOn = api.on.bind(api);
  api.on = (name, fn) => {
    map.on(name, fn);
    return api;
  };
  return api;
}

function createLeafletRouteLayer(map) {
  const group = L.layerGroup().addTo(map);
  let line = null;
  let driver = null;
  let routeCoords = [];

  return {
    show(route) {
      group.clearLayers();
      driver = null;
      routeCoords = route.coordinates || [];
      const latlngs = routeCoords.map((point) => [point.lat, point.lon]);
      L.polyline(latlngs, { color: "#4c1d95", weight: 10, opacity: 0.4, lineJoin: "round" }).addTo(group);
      line = L.polyline(latlngs, { color: "#d946ef", weight: 6, opacity: 0.95, lineJoin: "round" }).addTo(group);
      L.marker(latlngs[0], { icon: endIcon("A", "#1f7a4d"), keyboard: false, zIndexOffset: 600 }).addTo(group);
      L.marker(latlngs[latlngs.length - 1], {
        icon: endIcon("B", "#b42318"),
        keyboard: false,
        zIndexOffset: 600,
      }).addTo(group);
    },
    fit() {
      if (!line) return;
      map.fitBounds(line.getBounds(), {
        paddingTopLeft: [48, 120],
        paddingBottomRight: [48, 160],
        maxZoom: 14,
      });
    },
    clear() {
      group.clearLayers();
      line = null;
      driver = null;
      routeCoords = [];
    },
    setDriver(lat, lon, heading) {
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
    },
    hideDriver() {
      if (!driver) return;
      group.removeLayer(driver);
      driver = null;
    },
  };
}

function renderLeafletMarkers(layer, places, selectedId, onSelect) {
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
      zIndexOffset: category.id === "truck_stop" ? 400 : category.id === "parking" ? 250 : 0,
    });
    marker.on("click", (event) => {
      L.DomEvent.stopPropagation(event);
      onSelect(place);
    });
    marker.addTo(layer);
  }
}

function pinElement(category, place, selectedId) {
  const selected = place.id === selectedId ? " is-selected" : "";
  const size = category.id === "truck_stop" ? 48 : 42;
  const inner = category.glyph.startsWith("<")
    ? category.glyph
    : `<span class="pin-letter">${category.glyph}</span>`;
  const el = document.createElement("div");
  el.className = "pin-wrap";
  el.innerHTML = `<span class="pin${selected}" style="width:${size}px;height:${size}px;background:${category.color};color:${category.ink}" title="${escapeHtml(formatTitle(place))}">${inner}</span>`;
  el.style.width = `${size}px`;
  el.style.height = `${size}px`;
  el.title = formatTitle(place);
  return el;
}

function formatTitle(place) {
  return place.tags.name || place.tags.brand || place.tags.operator || "Place";
}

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
