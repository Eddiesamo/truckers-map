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
  SATELLITE_ATTRIBUTION,
  SATELLITE_PLACES_URL,
  SATELLITE_ROADS_URL,
  SATELLITE_URL,
  TILE_ATTRIBUTION,
  TILE_URL,
} from "./config.js";
import { brandFor } from "./brands.js";
import { categoryById } from "./categories.js";
import { clearanceBadge } from "./hazards.js";
import {
  applyCommercialGpsStyle,
  darkPlaceholderStyle,
  rasterFallbackStyle,
  satelliteStyle,
  ROUTE_STYLE,
  ROUTE_WIDTHS,
} from "./map-style.js";
import { escapeHtml, metersBetween } from "./places.js";
import { accuracyRing, splitRouteAtProgress } from "./nav.js";

export async function createMap(element, view) {
  if (canUseMapLibre()) return createMapLibreMap(element, view);
  await loadLeaflet();
  return createLeafletMap(element, view);
}

function loadLeaflet() {
  if (typeof L !== "undefined") return Promise.resolve();
  return new Promise((resolve, reject) => {
    const css = document.createElement("link");
    css.rel = "stylesheet";
    css.href = "./vendor/leaflet/leaflet.css";
    document.head.appendChild(css);
    const script = document.createElement("script");
    script.src = "./vendor/leaflet/leaflet.js";
    script.onload = () => resolve();
    script.onerror = () => reject(new Error("Leaflet failed to load."));
    document.head.appendChild(script);
  });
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

export function createHazardLayer(map) {
  return map.createHazardLayer();
}

export function renderMarkers(layer, places, selectedId, onSelect) {
  layer.setPlaces(places, selectedId, onSelect);
}

export function renderHazards(layer, hazards, exits, selectedId, onSelect, nextExitId = null) {
  layer.setHazards(hazards, exits, selectedId, onSelect, nextExitId);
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

async function loadCommercialStyle(night = false) {
  // Live Server and a phone on a weak signal should not wait on the
  // style download before the roads can draw. The saved copy is local.
  const local = await fetch("./data/liberty.json");
  if (local.ok) return applyCommercialGpsStyle(await local.json(), { night });
  const response = await fetch(MAPLIBRE_STYLE_URL);
  if (!response.ok) throw new Error("Map style download failed.");
  const style = await response.json();
  return applyCommercialGpsStyle(style, { night });
}

async function createMapLibreMap(element, view) {
  const listeners = { moveend: [], click: [], dragstart: [], zoomend: [], locationerror: [] };
  // Show a blank map immediately. Waiting for the full road style
  // before creating the map is what made startup feel stuck.
  let style = darkPlaceholderStyle();
  let rasterFallback = false;
  let roadStyle = style;
  let basemap = "map";
  let nightMode = false;
  let styleToken = 0;

  const gl = new maplibregl.Map({
    container: element,
    style,
    center: [view.lng, view.lat],
    zoom: view.zoom,
    pitch: 0,
    bearing: 0,
    maxPitch: 70,
    attributionControl: true,
  });
  gl.addControl(new maplibregl.NavigationControl({ showCompass: false, visualizePitch: false }), "top-right");
  // One mouse-wheel notch should move the map a useful step. The
  // default rate is too small, so zooming felt like holding still
  // and scrolling over and over.
  // Wheel zoom follows the mouse, so scrolling zooms toward the
  // spot under the cursor instead of the middle of the screen.
  gl.scrollZoom.setWheelZoomRate(1 / 70);
  gl.scrollZoom.setZoomRate(1 / 40);
  gl.dragPan.enable();
  gl.scrollZoom.enable();

  let ready = false;
  const pending = [];
  let lastUserGesture = 0;
  let followTarget = null;
  let followCurrent = null;
  let followFrame = 0;
  let followLastTick = 0;
  let followPaint = null;
  let drivingView = false;
  function markUserGesture() {
    lastUserGesture = Date.now();
  }
  element.addEventListener("pointerdown", markUserGesture);
  element.addEventListener("touchstart", markUserGesture, { passive: true });

  function whenReady(fn) {
    if (ready) fn();
    else pending.push(fn);
  }
  function emit(name, payload) {
    for (const fn of listeners[name] || []) fn(payload);
  }

  function markStyleReady() {
    ready = true;
    pending.splice(0).forEach((fn) => fn());
    applyDrivingView(gl, drivingView);
    emit("style");
    emit("moveend");
  }
  gl.on("load", markStyleReady);
  function loadRoadStyle() {
    const token = ++styleToken;
    loadCommercialStyle(nightMode)
      .then((fresh) => {
        if (token !== styleToken || basemap !== "map") return;
        roadStyle = fresh;
        rasterFallback = false;
        gl.setStyle(fresh);
        restoreAfterStyle();
      })
      .catch(() => {
        if (token !== styleToken || basemap !== "map") return;
        rasterFallback = true;
        roadStyle = rasterFallbackStyle(TILE_URL, TILE_ATTRIBUTION);
        gl.setStyle(roadStyle);
        restoreAfterStyle();
      });
  }
  loadRoadStyle();
  function restoreAfterStyle() {
    // This MapLibre build does not always fire style.load after
    // setStyle(). Wait until the new pictures are ready, then put
    // the route and hazard layers back.
    if (gl.isStyleLoaded()) markStyleReady();
    else gl.once("idle", restoreAfterStyle);
  }
  gl.on("moveend", (event) => emit("moveend", event));
  gl.on("click", (event) => emit("click", event));
  gl.on("dragstart", (event) => emit("dragstart", event));
  gl.on("zoomend", (event) => emit("zoomend", event));
  gl.on("error", (event) => {
    const message = String(event?.error?.message || event?.error || "");
    if (!rasterFallback && /style|Failed to fetch|AJAX|glyph|sprite|unknown property|layers\[/i.test(message)) {
      rasterFallback = true;
      try {
        gl.setStyle(rasterFallbackStyle(TILE_URL, TILE_ATTRIBUTION));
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
    getBasemap() {
      return basemap;
    },
    setDrivingView(on) {
      drivingView = Boolean(on);
      whenReady(() => applyDrivingView(gl, drivingView));
    },
    setGestureLock(on) {
      const locked = Boolean(on);
      const method = locked ? "disable" : "enable";
      gl.dragPan[method]();
      gl.scrollZoom[method]();
      gl.touchZoomRotate[method]();
      gl.doubleClickZoom[method]();
      gl.boxZoom[method]();
    },
    onFollowPaint(fn) {
      followPaint = fn;
    },
    setNight(on) {
      const next = Boolean(on);
      if (next === nightMode) return;
      nightMode = next;
      if (basemap !== "map" || rasterFallback) return;
      loadRoadStyle();
    },
    setBasemap(mode) {
      const next = mode === "satellite" ? "satellite" : "map";
      if (next === basemap) return;
      basemap = next;
      ready = false;
      if (next === "satellite") {
        gl.setMaxZoom(19);
        gl.setStyle(satelliteStyle(SATELLITE_URL, SATELLITE_ATTRIBUTION, SATELLITE_ROADS_URL, SATELLITE_PLACES_URL));
        restoreAfterStyle();
        return;
      }
      // MapLibre mutates the style object it is given. Reload the
      // commercial road style so Map comes back light, not the raw
      // Liberty colors.
      gl.setMaxZoom(22);
      loadRoadStyle();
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
    stopFollow() {
      followTarget = null;
      followCurrent = null;
      followLastTick = 0;
      if (followFrame) cancelAnimationFrame(followFrame);
      followFrame = 0;
      gl.setPadding({ top: 0, bottom: 0, left: 0, right: 0 });
    },
    setView(latlng, zoom, options = {}) {
      api.stopFollow();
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
      const pitch = options.flat ? 0 : NAV_POV_PITCH;
      const camera = povCamera(lat, lon, heading, height, pitch);
      whenReady(() => {
        // Entering follow eases so 2D, 3D, and Recenter feel smooth.
        // Follow ticks update a target; a short animation loop slides
        // the map under the truck instead of jumping every GPS fix.
        if (options.animate === false) {
          followTarget = {
            lat,
            lon,
            heading: Number.isFinite(heading) ? heading : 0,
            height,
            pitch,
          };
          if (!followFrame) followFrame = requestAnimationFrame(tickFollow);
        } else {
          api.stopFollow();
          gl.easeTo({ ...camera, duration: 700 });
        }
      });
    },
    fitRoute(coordinates) {
      if (!coordinates?.length) return;
      whenReady(() => {
        const bounds = new maplibregl.LngLatBounds();
        for (const point of coordinates) bounds.extend([point.lon, point.lat]);
        api.stopFollow();
        gl.setPadding({ top: 0, bottom: 0, left: 0, right: 0 });
        gl.fitBounds(bounds, {
          padding: { top: 150, bottom: 230, left: 56, right: 56 },
          maxZoom: 14,
          pitch: 0,
          bearing: 0,
          duration: 700,
        });
      });
    },
    locate({ setView = false, maxZoom = 14, jump = false, onLocated } = {}) {
      if (!navigator.geolocation) {
        emit("locationerror");
        return;
      }
      navigator.geolocation.getCurrentPosition(
        (position) => {
          const latlng = [position.coords.latitude, position.coords.longitude];
          if (setView) {
            if (jump) api.setView(latlng, maxZoom, { animate: false });
            else api.flyTo(latlng, maxZoom);
          }
          onLocated?.({
            lat: position.coords.latitude,
            lon: position.coords.longitude,
          });
        },
        () => emit("locationerror"),
        { enableHighAccuracy: false, timeout: 8000, maximumAge: 120000 }
      );
    },
    createMarkerLayer() {
      return createGlMarkerLayer(gl, whenReady);
    },
    createRouteLayer() {
      const layer = createGlRouteLayer(gl, whenReady, api);
      api.onFollowPaint((pos) => layer.paintFollow?.(pos));
      return layer;
    },
    createHazardLayer() {
      return createGlHazardLayer(gl, whenReady);
    },
  };

  function povCamera(lat, lon, heading, height, pitch = NAV_POV_PITCH) {
    const flat = pitch === 0;
    return {
      center: [lon, lat],
      zoom: flat ? 16.6 : NAV_POV_ZOOM,
      pitch,
      bearing: Number.isFinite(heading) ? heading : 0,
      // jumpTo ignores offset in this MapLibre build. Top padding
      // moves the truck down the screen so it sits near the bottom
      // center, looking forward up the road.
      padding: {
        // Lower-middle: room ahead on the road, and the truck stays
        // above the bottom controls.
        top: Math.round(height * (flat ? 0.28 : 0.34)),
        bottom: Math.round(height * 0.18),
        left: 0,
        right: 0,
      },
    };
  }

  function lerp(a, b, t) {
    return a + (b - a) * t;
  }

  function lerpHeading(from, to, t) {
    let delta = ((to - from + 540) % 360) - 180;
    return (from + delta * t + 360) % 360;
  }

  function tickFollow() {
    followFrame = 0;
    if (!followTarget || !ready) return;
    const now = performance.now();
    const dt = followLastTick ? Math.min(80, now - followLastTick) : 16;
    followLastTick = now;
    if (!followCurrent) followCurrent = { ...followTarget };
    else {
      // Lock the camera to the truck so it stays planted on screen
      // even when the browser paints slowly. Only heading eases,
      // and that ease is based on elapsed time, not frame count.
      // Ease both the truck position and the map rotation so the
      // road slides under the cab instead of jumping each GPS fix.
      const posT = 1 - Math.exp(-dt / 160);
      const headingT = 1 - Math.exp(-dt / 140);
      followCurrent.lat = lerp(followCurrent.lat, followTarget.lat, posT);
      followCurrent.lon = lerp(followCurrent.lon, followTarget.lon, posT);
      followCurrent.heading = lerpHeading(followCurrent.heading, followTarget.heading, headingT);
      followCurrent.height = followTarget.height;
      followCurrent.pitch = followTarget.pitch;
    }
    gl.jumpTo(povCamera(followCurrent.lat, followCurrent.lon, followCurrent.heading, followCurrent.height, followCurrent.pitch));
    followPaint?.(followCurrent);
    const headingLeft = Math.abs(((followCurrent.heading - followTarget.heading + 540) % 360) - 180);
    const moved = Math.abs(followCurrent.lat - followTarget.lat) + Math.abs(followCurrent.lon - followTarget.lon);
    if (headingLeft > 0.4 || moved > 0.000002) followFrame = requestAnimationFrame(tickFollow);
  }

  element.addEventListener("wheel", () => {
    markUserGesture();
    // Follow jumpTo runs every frame and cancels wheel zoom. Stop
    // that lock in the capture phase so the notch can change zoom.
    api.stopFollow();
  }, { passive: true, capture: true });

  return api;
}

function createGlMarkerLayer(gl, whenReady) {
  const markers = new Map();
  return {
    setPlaces(places, selectedId, onSelect) {
      whenReady(() => {
        const keep = new Set();
        const drawn = [];
        for (const place of places) {
          const category = categoryById(place.category);
          if (!category) continue;
          const [lat, lon] = [place.lat, place.lon];
          drawn.push({ lat, lon });
          keep.add(place.id);
          const existing = markers.get(place.id);
          if (existing) {
            existing.setLngLat([lon, lat]);
            const root = existing.getElement();
            root.querySelector(".pin, .brand-pin")?.classList.toggle("is-selected", place.id === selectedId);
            paintScaleChip(root, place);
            continue;
          }
          const el = pinElement(category, place, selectedId);
          el.addEventListener("click", (event) => {
            event.stopPropagation();
            onSelect(place);
          });
          const marker = new maplibregl.Marker({
            element: el,
            anchor: "center",
            pitchAlignment: "map",
            rotationAlignment: "viewport",
          })
            .setLngLat([lon, lat])
            .addTo(gl);
          markers.set(place.id, marker);
        }
        for (const [id, marker] of markers) {
          if (keep.has(id)) continue;
          marker.remove();
          markers.delete(id);
        }
      });
    },
  };
}

function hazardLineData(hazards) {
  return {
    type: "FeatureCollection",
    features: hazards
      .filter((item) => item.category === "restricted_road" && item.geometry?.length >= 2)
      .map((item) => ({
        type: "Feature",
        properties: { id: item.id },
        geometry: {
          type: "LineString",
          coordinates: item.geometry.map((point) => [point.lon, point.lat]),
        },
      })),
  };
}

function createGlHazardLayer(gl, whenReady) {
  let markers = [];
  let clickBound = false;
  let current = [];
  let onSelect = () => {};
  let markerSignature = "";

  function ensureLayers() {
    if (gl.getSource("restricted-roads")) return;
    clickBound = false;
    gl.addSource("restricted-roads", {
      type: "geojson",
      data: { type: "FeatureCollection", features: [] },
    });
    gl.addLayer({
      id: "restricted-roads",
      type: "line",
      source: "restricted-roads",
      paint: {
        "line-color": "#ef4444",
        "line-width": 5,
        "line-opacity": 0.9,
        "line-dasharray": [1.4, 1.1],
      },
      layout: { "line-cap": "round", "line-join": "round" },
    });
  }

  function bindClick() {
    if (clickBound) return;
    clickBound = true;
    gl.on("click", "restricted-roads", (event) => {
      const id = event.features?.[0]?.properties?.id;
      const hazard = current.find((item) => item.id === id);
      if (!hazard) return;
      event.originalEvent?.stopPropagation?.();
      onSelect(hazard);
    });
    gl.on("mouseenter", "restricted-roads", () => {
      gl.getCanvas().style.cursor = "pointer";
    });
    gl.on("mouseleave", "restricted-roads", () => {
      gl.getCanvas().style.cursor = "";
    });
  }

  return {
    setHazards(hazards, exits, selectedId, selectHandler, nextExitId = null) {
      current = hazards;
      onSelect = selectHandler;
      const signature = [
        selectedId || "",
        nextExitId || "",
        ...(hazards || []).map((hazard) => hazard.id),
        ...(exits || []).map((exit) => exit.id),
      ].join("|");
      if (signature === markerSignature && markers.length) {
        whenReady(() => {
          ensureLayers();
          gl.getSource("restricted-roads")?.setData(hazardLineData(hazards));
        });
        return;
      }
      markerSignature = signature;
      whenReady(() => {
        ensureLayers();
        bindClick();
        gl.getSource("restricted-roads").setData(hazardLineData(hazards));
        for (const marker of markers) marker.remove();
        markers = [];
        // Draw exits first so low-clearance badges stay on top and
        // remain tappable when they share an interchange.
        for (const exit of exits || []) {
          const el = exitElement(exit, exit.id === nextExitId);
          markers.push(
            new maplibregl.Marker({ element: el, anchor: "center" })
              .setLngLat([exit.lon, exit.lat])
              .addTo(gl)
          );
        }
        for (const hazard of hazards) {
          if (hazard.category !== "low_clearance") continue;
          const el = clearanceElement(hazard, selectedId);
          el.addEventListener("click", (event) => {
            event.stopPropagation();
            onSelect(hazard);
          });
          markers.push(
            new maplibregl.Marker({
              element: el,
              anchor: "center",
              pitchAlignment: "map",
              rotationAlignment: "map",
            })
              .setLngLat([hazard.lon, hazard.lat])
              .addTo(gl)
          );
        }
      });
    },
  };
}

function createGlRouteLayer(gl, whenReady, api) {
  let driver = null;
  let ends = [];
  let routeCoords = [];
  let constructionZones = [];

  function clearEnds() {
    for (const marker of ends) marker.remove();
    ends = [];
  }

  function addEnds(coordinates) {
    clearEnds();
    if (!coordinates.length) return;
    const start = coordinates[0];
    const finish = coordinates[coordinates.length - 1];
    for (const [point, letter, color] of [
      [start, "A", "#1f7a4d"],
      [finish, "B", "#b42318"],
    ]) {
      const el = document.createElement("div");
      el.className = "pin-wrap";
      el.innerHTML = `<span class="route-end" style="background:${color}">${letter}</span>`;
      ends.push(new maplibregl.Marker({ element: el, anchor: "center" }).setLngLat([point.lon, point.lat]).addTo(gl));
    }
  }

  function ensureLayers() {
    if (gl.getSource("route-line")) return;
    gl.addSource("route-line", {
      type: "geojson",
      data: emptyLine(),
    });
    gl.addSource("route-traveled", {
      type: "geojson",
      data: emptyLine(),
    });
    gl.addSource("gps-accuracy", {
      type: "geojson",
      data: emptyLine(),
    });
    gl.addLayer({
      id: "gps-accuracy-fill",
      type: "fill",
      source: "gps-accuracy",
      paint: {
        "fill-color": "#1a73e8",
        "fill-opacity": 0.16,
      },
    });
    gl.addLayer({
      id: "route-traveled",
      type: "line",
      source: "route-traveled",
      paint: {
        "line-color": ROUTE_STYLE.traveled,
        "line-width": ROUTE_WIDTHS.traveled,
        "line-opacity": 0.9,
      },
      layout: { "line-cap": "round", "line-join": "round" },
    });
    gl.addSource("route-construction", {
      type: "geojson",
      data: { type: "FeatureCollection", features: [] },
    });
    gl.addLayer({
      id: "route-glow",
      type: "line",
      source: "route-line",
      paint: {
        "line-color": ROUTE_STYLE.glow,
        "line-width": ROUTE_WIDTHS.glow,
        "line-opacity": ROUTE_STYLE.glowOpacity,
        "line-blur": ROUTE_STYLE.glowBlur,
      },
      layout: { "line-cap": "round", "line-join": "round" },
    });
    gl.addLayer({
      id: "route-casing",
      type: "line",
      source: "route-line",
      paint: {
        "line-color": ROUTE_STYLE.casing,
        "line-width": ROUTE_WIDTHS.casing,
        "line-opacity": 0.95,
      },
      layout: { "line-cap": "round", "line-join": "round" },
    });
    gl.addLayer({
      id: "route-fill",
      type: "line",
      source: "route-line",
      paint: {
        "line-color": ROUTE_STYLE.fill,
        "line-width": ROUTE_WIDTHS.fill,
        "line-opacity": 0.98,
      },
      layout: { "line-cap": "round", "line-join": "round" },
    });
    gl.addLayer({
      id: "route-dash",
      type: "line",
      source: "route-line",
      paint: {
        "line-color": ROUTE_STYLE.dash,
        "line-width": ROUTE_WIDTHS.dash,
        "line-opacity": 0.7,
        "line-dasharray": [0.6, 2.2],
      },
      layout: { "line-cap": "round", "line-join": "round" },
    });
    gl.addLayer({
      id: "route-construction",
      type: "line",
      source: "route-construction",
      paint: {
        "line-color": "#f59e0b",
        "line-width": 8,
        "line-opacity": 0.95,
        "line-dasharray": [1.2, 1.1],
      },
      layout: { "line-cap": "round", "line-join": "round" },
    });
  }

  function emptyLine() {
    return { type: "Feature", geometry: { type: "LineString", coordinates: [] } };
  }

  function constructionData(zones) {
    return {
      type: "FeatureCollection",
      features: (zones || [])
        .filter((zone) => zone.geometry?.length > 1)
        .map((zone) => ({
          type: "Feature",
          geometry: {
            type: "LineString",
            coordinates: zone.geometry.map((point) => [point.lon, point.lat]),
          },
        })),
    };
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

  let lastDriver = null;
  api.on("style", () => {
    if (routeCoords.length) {
      whenReady(() => {
        ensureLayers();
        gl.getSource("route-line").setData(lineData(routeCoords));
        if (gl.getSource("route-construction")) {
          gl.getSource("route-construction").setData(constructionData(constructionZones));
        }
        addEnds(routeCoords);
      });
    }
    if (lastDriver) layer.setDriver(lastDriver.lat, lastDriver.lon, lastDriver.heading, lastDriver.options);
  });

  const layer = {
    showConstruction(zones) {
      constructionZones = zones || [];
      whenReady(() => {
        ensureLayers();
        gl.getSource("route-construction").setData(constructionData(constructionZones));
      });
    },
    show(route) {
      routeCoords = route.coordinates || [];
      whenReady(() => {
        ensureLayers();
        gl.getSource("route-line").setData(lineData(routeCoords));
        if (gl.getSource("route-traveled")) gl.getSource("route-traveled").setData(emptyLine());
        addEnds(routeCoords);
      });
    },
    fit() {
      api.fitRoute(routeCoords);
    },
    clear() {
      routeCoords = [];
      constructionZones = [];
      whenReady(() => {
        if (gl.getSource("route-line")) gl.getSource("route-line").setData(emptyLine());
        if (gl.getSource("route-construction")) {
          gl.getSource("route-construction").setData({ type: "FeatureCollection", features: [] });
        }
        if (gl.getSource("route-traveled")) gl.getSource("route-traveled").setData(emptyLine());
        if (gl.getSource("gps-accuracy")) gl.getSource("gps-accuracy").setData(emptyLine());
        clearEnds();
      });
      this.hideDriver();
    },
    setDriver(lat, lon, heading, options = {}) {
      lastDriver = { lat, lon, heading, options };
      whenReady(() => {
        const pov = Boolean(options.pov);
        if (driver && !driver.getElement()?.isConnected) driver = null;
        if (!driver) {
          const el = document.createElement("div");
          el.className = "driver-marker";
          el.innerHTML = truckMarkup();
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
        driver.setRotation(pov ? 0 : Number.isFinite(heading) ? heading : 0);
        driver.getElement().classList.toggle("is-pov", pov);
      });
    },
    paintFollow(pos) {
      if (!driver || !pos) return;
      driver.setLngLat([pos.lon, pos.lat]);
    },
    setProgress(progressMeters) {
      whenReady(() => {
        ensureLayers();
        const split = splitRouteAtProgress(routeCoords, progressMeters);
        gl.getSource("route-traveled").setData(lineData(split.traveled));
        gl.getSource("route-line").setData(lineData(split.remaining.length > 1 ? split.remaining : routeCoords));
      });
    },
    setAccuracy(lat, lon, meters) {
      whenReady(() => {
        ensureLayers();
        if (!Number.isFinite(meters) || meters <= 0) {
          gl.getSource("gps-accuracy").setData(emptyLine());
          return;
        }
        const ring = accuracyRing(lat, lon, meters);
        gl.getSource("gps-accuracy").setData({
          type: "Feature",
          geometry: {
            type: "Polygon",
            coordinates: [ring.map((point) => [point.lon, point.lat])],
          },
        });
      });
    },
    hideDriver() {
      lastDriver = null;
      if (!driver) return;
      driver.remove();
      driver = null;
      api.stopFollow();
    },
  };
  return layer;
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
  let basemap = "map";
  let tiles = L.tileLayer(TILE_URL, {
    maxZoom: 19,
    attribution: TILE_ATTRIBUTION,
  }).addTo(map);
  let labelTiles = null;
  L.control.zoom({ position: "topright" }).addTo(map);
  map.setView([view.lat, view.lng], view.zoom);

  const api = {
    engine: "leaflet",
    supports3d: false,
    getBasemap() {
      return basemap;
    },
    setNight() {},
    setDrivingView() {},
    setGestureLock(on) {
      if (on) {
        map.dragging.disable();
        map.touchZoom.disable();
        map.scrollWheelZoom.disable();
        map.doubleClickZoom.disable();
      } else {
        map.dragging.enable();
        map.touchZoom.enable();
        map.scrollWheelZoom.enable();
        map.doubleClickZoom.enable();
      }
    },
    onFollowPaint() {},
    setBasemap(mode) {
      const next = mode === "satellite" ? "satellite" : "map";
      if (next === basemap) return;
      basemap = next;
      map.removeLayer(tiles);
      if (labelTiles) {
        for (const layer of labelTiles) map.removeLayer(layer);
        labelTiles = null;
      }
      tiles = L.tileLayer(next === "satellite" ? SATELLITE_URL : TILE_URL, {
        maxZoom: 19,
        attribution: next === "satellite" ? SATELLITE_ATTRIBUTION : TILE_ATTRIBUTION,
      }).addTo(map);
      if (next === "satellite") {
        labelTiles = [
          L.tileLayer(SATELLITE_ROADS_URL, { maxZoom: 19, opacity: 1 }).addTo(map),
          L.tileLayer(SATELLITE_PLACES_URL, { maxZoom: 19, opacity: 0.92 }).addTo(map),
        ];
      }
    },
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
    locate({ setView = false, maxZoom = 14, onLocated } = {}) {
      if (!navigator.geolocation) {
        map.fire("locationerror");
        return;
      }
      navigator.geolocation.getCurrentPosition(
        (position) => {
          if (setView) map.setView([position.coords.latitude, position.coords.longitude], maxZoom);
          onLocated?.({ lat: position.coords.latitude, lon: position.coords.longitude });
        },
        () => map.fire("locationerror"),
        { enableHighAccuracy: false, timeout: 8000, maximumAge: 120000 }
      );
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
    createHazardLayer() {
      return createLeafletHazardLayer(map);
    },
  };
  map.on("locationerror", () => {});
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
    showConstruction(zones) {
      for (const zone of zones || []) {
        if (!zone.geometry || zone.geometry.length < 2) continue;
        L.polyline(
          zone.geometry.map((point) => [point.lat, point.lon]),
          { color: "#f59e0b", weight: 6, opacity: 0.95, dashArray: "8 8" }
        ).addTo(group);
      }
    },
    show(route) {
      group.clearLayers();
      driver = null;
      routeCoords = route.coordinates || [];
      const latlngs = routeCoords.map((point) => [point.lat, point.lon]);
      L.polyline(latlngs, {
        color: ROUTE_STYLE.casing,
        weight: 8,
        opacity: 0.95,
        lineJoin: "round",
      }).addTo(group);
      line = L.polyline(latlngs, {
        color: ROUTE_STYLE.fill,
        weight: 5,
        opacity: 0.98,
        lineJoin: "round",
      }).addTo(group);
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
    setProgress() {},
    setAccuracy() {},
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

function createLeafletHazardLayer(map) {
  const group = L.layerGroup().addTo(map);
  return {
    setHazards(hazards, exits, selectedId, onSelect, nextExitId = null) {
      group.clearLayers();
      for (const hazard of hazards) {
        if (hazard.category === "restricted_road" && hazard.geometry?.length >= 2) {
          const line = L.polyline(
            hazard.geometry.map((point) => [point.lat, point.lon]),
            { color: "#ef4444", weight: 5, opacity: 0.9, dashArray: "8 7" }
          );
          line.on("click", (event) => {
            L.DomEvent.stopPropagation(event);
            onSelect(hazard);
          });
          line.addTo(group);
        }
      }
      for (const exit of exits || []) {
        L.marker([exit.lat, exit.lon], {
          icon: L.divIcon({
            className: "pin-wrap",
            html: exitElement(exit, exit.id === nextExitId).outerHTML,
            iconSize: [54, 22],
            iconAnchor: [27, 11],
          }),
          keyboard: false,
        }).addTo(group);
      }
      for (const hazard of hazards) {
        if (hazard.category !== "low_clearance") continue;
        const marker = L.marker([hazard.lat + 0.00028, hazard.lon], {
          icon: L.divIcon({
            className: "pin-wrap",
            html: clearanceElement(hazard, selectedId).outerHTML,
            iconSize: [72, 28],
            iconAnchor: [36, 14],
          }),
          keyboard: true,
          zIndexOffset: 500,
        });
        marker.on("click", (event) => {
          L.DomEvent.stopPropagation(event);
          onSelect(hazard);
        });
        marker.addTo(group);
      }
    },
  };
}

function renderLeafletMarkers(layer, places, selectedId, onSelect) {
  layer.clearLayers();
  const drawn = [];
  for (const place of places) {
    const category = categoryById(place.category);
    if (!category) continue;
    const [lat, lon] = [place.lat, place.lon];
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

function pinSize(category) {
  return category.id === "truck_stop" ? 48 : 42;
}

function pinElement(category, place, selectedId) {
  const selected = place.id === selectedId ? " is-selected" : "";
  const brand = category.id === "truck_stop" ? brandFor(place) : null;
  const el = document.createElement("div");
  el.className = "pin-wrap";
  if (brand) {
    el.innerHTML = `<span class="brand-pin${selected}" style="background:${brand.bg};color:${brand.fg}" title="${escapeHtml(formatTitle(place))}">${escapeHtml(brand.label)}</span>`;
    el.style.width = "54px";
    el.style.height = "28px";
  } else {
    const size = pinSize(category);
    const inner = category.glyph.startsWith("<")
      ? category.glyph
      : `<span class="pin-letter">${category.glyph}</span>`;
    el.innerHTML = `<span class="pin${selected}" style="width:${size}px;height:${size}px;background:${category.color};color:${category.ink}" title="${escapeHtml(formatTitle(place))}">${inner}</span>`;
    el.style.width = `${size}px`;
    el.style.height = `${size}px`;
  }
  paintScaleChip(el, place);
  el.title = formatTitle(place);
  return el;
}

function paintScaleChip(el, place) {
  if (place.category !== "weigh_station") return;
  let chip = el.querySelector(".scale-chip");
  if (!chip) {
    chip = document.createElement("span");
    chip.className = "scale-chip";
    el.appendChild(chip);
  }
  const closed = place.scaleStatus === "closed";
  chip.textContent = closed ? "CLOSED" : "OPEN";
  chip.classList.toggle("is-closed", closed);
  chip.classList.toggle("is-reported", Boolean(place.scaleReported));
  el.style.width = "54px";
  el.style.height = "58px";
}

function clearanceElement(hazard, selectedId) {
  const selected = hazard.id === selectedId ? " is-selected" : "";
  const badge = clearanceBadge(hazard.tags) || "LOW";
  const el = document.createElement("div");
  el.className = "pin-wrap";
  el.innerHTML = `<span class="clearance-badge${selected}" title="${escapeHtml(badge)}">${escapeHtml(badge)}</span>`;
  return el;
}

function exitElement(exit, next = false) {
  const el = document.createElement("div");
  el.className = "pin-wrap";
  el.innerHTML = `<span class="exit-badge${next ? " is-next" : ""}">Exit ${escapeHtml(exit.tags.ref)}</span>`;
  return el;
}

function applyDrivingView(gl, on) {
  if (!gl.getStyle()?.layers) return;
  for (const layer of gl.getStyle().layers) {
    const extrusion = layer.type === "fill-extrusion" || layer.id === "building-3d";
    const quiet =
      layer.id === "building" ||
      extrusion ||
      layer.id.includes("hatching") ||
      layer.id === "road_area_pattern" ||
      layer.id === "highway-name-minor" ||
      layer.id.startsWith("poi") ||
      layer.id.startsWith("place_suburb") ||
      layer.id.startsWith("place_village") ||
      layer.id === "housenumber";
    if (!quiet || !gl.getLayer(layer.id)) continue;
    // 3D buildings stay hidden even after navigation ends, so a style
    // reload cannot put ghost towers back on the road.
    gl.setLayoutProperty(layer.id, "visibility", extrusion || on ? "none" : "visible");
  }
}

function formatTitle(place) {
  return place.tags.name || place.tags.brand || place.tags.operator || categoryById(place.category)?.label || "Place";
}

function spreadOut(place, drawn) {
  const steps = [
    [0, 0],
    [0.00022, 0],
    [0, 0.00022],
    [-0.00022, 0],
    [0, -0.00022],
    [0.00022, 0.00022],
    [-0.00022, 0.00022],
    [0.00022, -0.00022],
  ];
  for (const [dLat, dLon] of steps) {
    const lat = place.lat + dLat;
    const lon = place.lon + dLon;
    if (!drawn.some((other) => metersBetween({ lat, lon }, other) < 22)) return [lat, lon];
  }
  return [place.lat + 0.0003, place.lon + 0.0003];
}

function pinIcon(category, place, selectedId) {
  const selected = place.id === selectedId ? " is-selected" : "";
  const brand = category.id === "truck_stop" ? brandFor(place) : null;
  if (brand) {
    return L.divIcon({
      className: "pin-wrap",
      html: `<span class="brand-pin${selected}" style="background:${brand.bg};color:${brand.fg}" title="${escapeHtml(formatTitle(place))}">${escapeHtml(brand.label)}</span>`,
      iconSize: [54, 28],
      iconAnchor: [27, 14],
    });
  }
  const size = pinSize(category);
  const inner = category.glyph.startsWith("<")
    ? category.glyph
    : `<span class="pin-letter">${category.glyph}</span>`;
  const chip = place.category === "weigh_station"
    ? `<span class="scale-chip${place.scaleStatus === "closed" ? " is-closed" : ""}${place.scaleReported ? " is-reported" : ""}">${place.scaleStatus === "closed" ? "CLOSED" : "OPEN"}</span>`
    : "";
  return L.divIcon({
    className: "pin-wrap",
    html: `<span class="pin${selected}" style="width:${size}px;height:${size}px;background:${category.color};color:${category.ink}" title="${escapeHtml(formatTitle(place))}">${inner}</span>${chip}`,
    iconSize: place.category === "weigh_station" ? [54, 58] : [size, size],
    iconAnchor: place.category === "weigh_station" ? [27, 21] : [size / 2, size / 2],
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

function truckMarkup() {
  // Top-down semi: cab at the top of the SVG, trailer behind it.
  // Heading 0 means the truck is pointing up the screen.
  return `<span class="truck-icon" aria-hidden="true">
    <svg viewBox="0 0 64 128" width="42" height="84">
      <rect x="18" y="46" width="28" height="72" rx="3" fill="#d5dde6" stroke="#1a222b" stroke-width="2"></rect>
      <rect x="21" y="52" width="22" height="7" rx="1" fill="#8b9aab"></rect>
      <rect x="21" y="104" width="22" height="8" rx="1" fill="#8b9aab"></rect>
      <rect x="16" y="8" width="32" height="36" rx="5" fill="#1d4ed8" stroke="#0b1a2b" stroke-width="2"></rect>
      <rect x="20" y="13" width="24" height="11" rx="2" fill="#93c5fd"></rect>
      <rect x="22" y="28" width="20" height="10" rx="2" fill="#1e3a8a"></rect>
      <rect x="12" y="18" width="5" height="10" rx="1" fill="#111827"></rect>
      <rect x="47" y="18" width="5" height="10" rx="1" fill="#111827"></rect>
      <rect x="12" y="54" width="5" height="12" rx="1" fill="#111827"></rect>
      <rect x="47" y="54" width="5" height="12" rx="1" fill="#111827"></rect>
      <rect x="12" y="98" width="5" height="12" rx="1" fill="#111827"></rect>
      <rect x="47" y="98" width="5" height="12" rx="1" fill="#111827"></rect>
      <circle cx="23" cy="11" r="2.1" fill="#f8fafc"></circle>
      <circle cx="41" cy="11" r="2.1" fill="#f8fafc"></circle>
    </svg>
  </span>`;
}

function driverIcon(heading) {
  return L.divIcon({
    className: "pin-wrap",
    html: `<span style="display:block;transform:rotate(${heading}deg)">${truckMarkup()}</span>`,
    iconSize: [48, 92],
    iconAnchor: [24, 46],
  });
}
