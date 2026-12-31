// Wires the map, the layer buttons, search, and "find me" together.
// Start here if you want to see how a tap becomes a place card.

import { CATEGORIES, categoryById } from "./categories.js";
import { DEBOUNCE_MS, DEFAULT_VIEW, HAZARD_MIN_ZOOM, MIN_ZOOM, STOP_MIN_ZOOM } from "./config.js";
import {
  localStopSuggestions,
  mergeSuggestions,
  rankSuggestions,
  refineSuggestions,
  searchPlaces,
  suggestPlaces,
} from "./geocode.js";
import { hideDetails, showDetails } from "./details.js";
import {
  boundsToBbox,
  createHazardLayer,
  createMap,
  createMarkerLayer,
  createRouteLayer,
  renderHazards,
  renderMarkers,
} from "./map.js";
import { formatDistance } from "./nav.js";
import { createNavUi } from "./nav-ui.js";
import { areaIsTooWide, hazardAreaIsTooWide, loadHazards, loadPlaces, loadWeighStations, queryMode } from "./overpass.js";
import { areaDieselPrice, loadDieselPrices } from "./diesel.js";
import { isFavorite, loadFavorites, toggleFavorite } from "./favorites.js";
import { formatPlace, metersBetween, nearestTruckStops, nearbyStopBits, placesAlongRoute, showerLabel } from "./places.js";
import { dieselLabel, formatReportAge, parkingLabel, saveReport, saveScaleReport, scaleStatus } from "./reports.js";
import { nearbyScales, passByUpdate } from "./scales.js";
import { formatProfileSummary, loadTruckProfile } from "./truck-profile.js";
import { isNightAt } from "./sky.js";
import { loadUsTruckStops, truckStopCatalog, truckStopsInBounds } from "./truck-stops.js";

const statusEl = document.querySelector("#status");
const retryButton = document.querySelector("#retry-btn");
const searchForm = document.querySelector("#search-form");
const searchInput = document.querySelector("#search-input");
const searchResults = document.querySelector("#search-results");
const locateButton = document.querySelector("#locate-btn");
const layerRoot = document.querySelector("#layer-toggles");
const layersButton = document.querySelector("#layers-btn");
const layersDrawer = document.querySelector("#layers-drawer");
const quickFilters = document.querySelector("#quick-filters");
const routeStops = document.querySelector("#route-stops");
const routeStopList = document.querySelector("#route-stop-list");
const nearbyStops = document.querySelector("#nearby-stops");
const nearbyStopList = document.querySelector("#nearby-stop-list");
const basemapMapButton = document.querySelector("#basemap-map");
const basemapSatelliteButton = document.querySelector("#basemap-satellite");
const themeAutoButton = document.querySelector("#theme-auto");
const themeDayButton = document.querySelector("#theme-day");
const themeNightButton = document.querySelector("#theme-night");
const navStops = document.querySelector("#nav-stops");
const navStopList = document.querySelector("#nav-stop-list");
const truckChip = document.querySelector("#truck-chip");
const scaleAlert = document.querySelector("#scale-alert");
const scaleAlertTitle = document.querySelector("#scale-alert-title");
const scaleAlertStatus = document.querySelector("#scale-alert-status");
const scaleOpenButton = document.querySelector("#scale-open");
const scaleClosedButton = document.querySelector("#scale-closed");
const scalePass = new Map();
let activeScale = null;

const state = {
  layers: loadLayers(),
  places: [],
  weighStations: [],
  truckStops: [],
  hazards: [],
  exits: [],
  selectedId: null,
  loading: false,
  error: "",
  reduced: false,
  mode: "trucks",
  token: 0,
  controller: null,
  driver: null,
};

const savedStart = loadLastLocation();
const startView = savedStart
  ? { lat: savedStart.lat, lng: savedStart.lon, zoom: 13 }
  : DEFAULT_VIEW;
const map = await createMap(document.querySelector("#map"), startView);
const markers = createMarkerLayer(map);
const hazardLayer = createHazardLayer(map);
const routeLayer = createRouteLayer(map);
const nav = createNavUi({
  map,
  routeLayer,
  searchPlaces,
  boundsToBbox,
  hideDetails,
  setStatus,
  onRouteChange() {
    paintRouteStops();
  },
  onNavFix() {
    paintNavStops(nav.currentRoute?.());
    const fix = nav.driverFix?.();
    if (fix) checkScales(fix);
    renderHazards(hazardLayer, visibleHazards(), visibleExits(), state.selectedId, selectFeature, nextExitId());
  },
});

let refreshTimer = null;
function scheduleRefresh() {
  clearTimeout(refreshTimer);
  refreshTimer = setTimeout(refresh, DEBOUNCE_MS);
}

buildLayerButtons();
buildQuickFilters();
buildBasemapTabs();
map.on("style", () => {
  draw();
});
map.on("moveend", () => {
  draw();
  updateStatus();
  paintNearbyStops();
  scheduleRefresh();
});
map.on("zoomend", () => {
  paintNearbyStops();
});
map.on("click", () => {
  hideSearchResults();
  hideDetails();
});
map.on("locationerror", () => {
  state.error = "";
  const saved = nav.driverFix?.();
  if (saved) {
    state.driver = saved;
    map.flyTo?.([saved.lat, saved.lon], 12);
    paintNearbyStops();
    setStatus("Using the last location fix.");
    return;
  }
  setStatus("Location is unavailable. Allow location for this site, or search for a city.");
});

searchForm.addEventListener("submit", onSearch);
searchInput.addEventListener("input", onSearchInput);
searchInput.addEventListener("keydown", onSearchKey);
searchInput.addEventListener("focus", () => {
  if (searchInput.value.trim().length >= 2) onSearchInput();
  else showSavedPlaces();
});
truckChip?.addEventListener("click", () => {
  document.querySelector("#truck-btn")?.click();
});
document.querySelector("#truck-save")?.addEventListener("click", () => {
  setTimeout(paintTruckChip, 0);
});
paintTruckChip();
function loadLastLocation() {
  try {
    const saved = JSON.parse(localStorage.getItem("truckers-map-last-location"));
    if (saved && Number.isFinite(saved.lat) && Number.isFinite(saved.lon)) {
      return { lat: saved.lat, lon: saved.lon };
    }
  } catch {
    return null;
  }
  return null;
}

function centerOnDriver() {
  if (nav.isNavigating()) return;
  const saved = state.driver || loadLastLocation();
  if (saved) {
    state.driver = saved;
    map.setView?.([saved.lat, saved.lon], Math.max(map.getZoom(), 13), { animate: false });
    paintNearbyStops();
    setStatus("Showing your last location. Updating GPS…");
  } else {
    setStatus("Finding your location…");
  }
  map.locate({
    setView: true,
    jump: !saved,
    maxZoom: 13,
    onLocated(fix) {
      state.driver = fix;
      nav.rememberLocation?.(fix);
      paintNearbyStops();
      checkScales(fix);
      watchDriver();
      setStatus("Location updated.");
    },
  });
}

function paintNearbyStops() {
  if (!nearbyStops || !nearbyStopList) return;
  if (!state.driver || nav.isNavigating() || map.getZoom() < 9) {
    nearbyStops.hidden = true;
    return;
  }
  const hits = nearestTruckStops(truckStopCatalog(), state.driver, 4);
  nearbyStopList.replaceChildren();
  for (const hit of hits) {
    const button = document.createElement("button");
    button.type = "button";
    const name = hit.place.tags.name || hit.place.tags.brand || "Truck stop";
    button.innerHTML = `<strong></strong><span></span>`;
    button.querySelector("strong").textContent = name;
    const live = liveStopInfo(hit.place);
    button.querySelector("span").textContent = nearbyStopBits({
      distance: formatDistance(hit.meters),
      diesel: live.diesel,
      parking: live.parking,
      showers: live.showers,
    }).join(" · ");
    button.addEventListener("click", () => selectFeature(hit.place));
    nearbyStopList.appendChild(button);
  }
  nearbyStops.hidden = hits.length === 0;
  if (hits.length && state.loading) {
    setStatus(`${hits.length} nearby stops · Loading parking and scales…`);
  } else if (!state.loading) {
    updateStatus();
  }
}

function nearbyStopCount() {
  if (!state.driver || nav.isNavigating?.() || map.getZoom() < 9) return 0;
  return nearestTruckStops(truckStopCatalog(), state.driver, 4).length;
}

function withNearbyStatus(text) {
  const nearby = nearbyStopCount();
  if (!nearby || /nearby/i.test(text)) return text;
  return `${nearby} nearby stop${nearby === 1 ? "" : "s"} · ${text}`;
}

locateButton.addEventListener("click", () => {
  hideSearchResults();
  centerOnDriver();
});
centerOnDriver();
retryButton.addEventListener("click", () => {
  state.error = "";
  refresh();
});
layersButton.addEventListener("click", () => {
  hideSearchResults();
  const open = layersDrawer.hidden;
  layersDrawer.hidden = !open;
  layersButton.setAttribute("aria-expanded", String(open));
});
document.querySelector("#directions-btn").addEventListener("click", hideSearchResults);
document.querySelector("#truck-btn").addEventListener("click", hideSearchResults);
document.addEventListener("keydown", (event) => {
  if (event.key === "Escape") {
    hideSearchResults();
    hideDetails();
    layersDrawer.hidden = true;
    layersButton.setAttribute("aria-expanded", "false");
    if (!nav.isNavigating()) nav.closePlanner();
  }
});

loadUsTruckStops()
  .then((stops) => {
    state.truckStops = stops;
    paintNearbyStops();
    draw();
    updateStatus();
    paintRouteStops();
  })
  .catch(() => {
    state.truckStops = [];
  });
// Let the local map and truck stops paint before the slower place server.
setTimeout(scheduleRefresh, 900);
registerServiceWorker();

function loadLayers() {
  let saved = null;
  try {
    saved = JSON.parse(localStorage.getItem("truckers-map-layers"));
  } catch {
    saved = null;
  }
  const layers = {};
  for (const category of CATEGORIES) {
    layers[category.id] =
      saved && typeof saved[category.id] === "boolean" ? saved[category.id] : category.defaultOn !== false;
  }
  return layers;
}

function buildLayerButtons() {
  layerRoot.replaceChildren();
  for (const group of [
    { id: "places", title: "Places" },
    { id: "hazards", title: "Hazards" },
  ]) {
    const heading = document.createElement("p");
    heading.className = "layer-group";
    heading.textContent = group.title;
    layerRoot.appendChild(heading);
    for (const category of CATEGORIES.filter((item) => item.group === group.id)) {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "layer-btn";
      button.dataset.cat = category.id;
      button.style.setProperty("--swatch", category.color);
      button.style.setProperty("--ink", category.ink);
      const icon = document.createElement("span");
      icon.className = "swatch";
      icon.innerHTML = category.glyph.startsWith("<")
        ? category.glyph
        : `<span class="pin-letter">${category.glyph}</span>`;
      const label = document.createElement("span");
      label.className = "layer-label";
      label.textContent = category.label;
      button.append(icon, label);
      button.addEventListener("click", () => {
        state.layers[category.id] = !state.layers[category.id];
        localStorage.setItem("truckers-map-layers", JSON.stringify(state.layers));
        if (state.selectedId) {
          const selected =
            state.places.find((place) => place.id === state.selectedId) ||
            state.hazards.find((place) => place.id === state.selectedId);
          if (selected && !state.layers[selected.category]) hideDetails();
        }
        paintLayers();
        paintQuickFilters();
        draw();
        updateStatus();
        paintRouteStops();
      });
      layerRoot.appendChild(button);
    }
  }
  paintLayers();
}

function paintLayers() {
  for (const button of layerRoot.querySelectorAll(".layer-btn")) {
    const on = Boolean(state.layers[button.dataset.cat]);
    button.classList.toggle("is-on", on);
    button.setAttribute("aria-pressed", String(on));
  }
}

function buildQuickFilters() {
  for (const button of quickFilters.querySelectorAll("button")) {
    button.addEventListener("click", () => {
      const id = button.dataset.quick;
      state.layers[id] = !state.layers[id];
      localStorage.setItem("truckers-map-layers", JSON.stringify(state.layers));
      paintLayers();
      paintQuickFilters();
      draw();
      updateStatus();
      paintRouteStops();
    });
  }
  paintQuickFilters();
}

function loadBasemap() {
  return localStorage.getItem("truckers-map-basemap") === "satellite" ? "satellite" : "map";
}

function paintBasemapTabs() {
  const satellite = map.getBasemap?.() === "satellite";
  basemapMapButton.setAttribute("aria-selected", String(!satellite));
  basemapSatelliteButton.setAttribute("aria-selected", String(satellite));
  basemapMapButton.classList.toggle("is-on", !satellite);
  basemapSatelliteButton.classList.toggle("is-on", satellite);
}

function setBasemap(mode) {
  map.setBasemap?.(mode);
  localStorage.setItem("truckers-map-basemap", mode === "satellite" ? "satellite" : "map");
  paintBasemapTabs();
}

function buildBasemapTabs() {
  basemapMapButton.addEventListener("click", () => setBasemap("map"));
  basemapSatelliteButton.addEventListener("click", () => setBasemap("satellite"));
  themeAutoButton.addEventListener("click", () => setThemeChoice("auto"));
  themeDayButton.addEventListener("click", () => setThemeChoice("day"));
  themeNightButton.addEventListener("click", () => setThemeChoice("night"));
  if (loadBasemap() === "satellite") map.setBasemap?.("satellite");
  paintBasemapTabs();
  applyThemeChoice();
  setInterval(applyThemeChoice, 60000);
}

function loadThemeChoice() {
  const saved = localStorage.getItem("truckers-map-theme");
  return saved === "day" || saved === "night" ? saved : "auto";
}

function applyThemeChoice() {
  const choice = loadThemeChoice();
  const here = state.driver || nav.driverFix?.();
  const night = choice === "night" || (choice === "auto" && isNightAt(here?.lat, here?.lon));
  map.setNight?.(night);
  document.body.classList.toggle("night-map", night);
  for (const [button, value] of [
    [themeAutoButton, "auto"],
    [themeDayButton, "day"],
    [themeNightButton, "night"],
  ]) {
    button.setAttribute("aria-selected", String(choice === value));
    button.classList.toggle("is-on", choice === value);
  }
}

function setThemeChoice(choice) {
  localStorage.setItem("truckers-map-theme", choice);
  applyThemeChoice();
}

function paintQuickFilters() {
  for (const button of quickFilters.querySelectorAll("button")) {
    const on = Boolean(state.layers[button.dataset.quick]);
    button.classList.toggle("is-on", on);
    button.setAttribute("aria-pressed", String(on));
  }
}

function driverAlongRoute(route, origin) {
  if (!origin || !route?.coordinates?.length) return 0;
  let best = 0;
  let bestMeters = Infinity;
  route.coordinates.forEach((point, index) => {
    const meters = metersBetween(origin, point);
    if (meters < bestMeters) {
      bestMeters = meters;
      best = index;
    }
  });
  return best;
}

function paintNavStops(route) {
  if (!navStops || !navStopList) return;
  if (!route?.coordinates?.length || !nav.isNavigating()) {
    navStops.hidden = true;
    navStopList.replaceChildren();
    return;
  }
  const origin = nav.driverFix?.() || state.driver;
  const alongNow = driverAlongRoute(route, origin);
  const hits = placesAlongRoute(truckStopCatalog(), route.coordinates, {
    categories: ["truck_stop"],
    limit: 12,
    maxMeters: 8000,
  })
    .filter((hit) => hit.along >= alongNow - 1)
    .map((hit) => ({
      ...hit,
      away: origin ? metersBetween(origin, hit.place) : hit.meters,
    }))
    .sort((a, b) => a.along - b.along || a.away - b.away)
    .slice(0, 3);
  navStopList.replaceChildren();
  for (const hit of hits) {
    const row = document.createElement("p");
    const live = liveStopInfo(hit.place);
    row.innerHTML = `<strong></strong><span></span>`;
    row.querySelector("strong").textContent = formatPlace(hit.place).title;
    row.querySelector("span").textContent = nearbyStopBits({
      distance: formatDistance(hit.away),
      diesel: live.diesel,
      parking: live.parking,
      showers: live.showers,
    }).join(" · ");
    navStopList.appendChild(row);
  }
  navStops.hidden = hits.length === 0;
}

function paintRouteStops() {
  const route = nav.currentRoute?.();
  paintNavStops(route);
  if (!route?.coordinates?.length || nav.isNavigating()) {
    routeStops.hidden = true;
    routeStopList.replaceChildren();
    return;
  }
  const hits = placesAlongRoute([...truckStopCatalog(), ...state.places], route.coordinates, {
    categories: ["truck_stop", "parking", "rest_area", "weigh_station"],
  });
  routeStops.hidden = hits.length === 0;
  routeStopList.replaceChildren();
  for (const hit of hits) {
    const place = hit.place;
    const button = document.createElement("button");
    button.type = "button";
    const name = formatPlace(place).title;
    button.innerHTML = `<strong></strong><span></span>`;
    button.querySelector("strong").textContent = name;
    button.querySelector("span").textContent = `${formatDistance(hit.meters)} off route`;
    button.addEventListener("click", () => selectFeature(place));
    routeStopList.appendChild(button);
  }
}

async function refresh() {
  const zoom = map.getZoom();
  const bbox = boundsToBbox(map.getBounds());
  state.controller?.abort();

  if (areaIsTooWide(zoom, bbox)) {
    state.loading = false;
    state.error = "";
    state.places = [];
    state.hazards = [];
    state.exits = [];
    state.reduced = false;
    draw();
    updateStatus();
    void refreshWeighStations(bbox);
    return;
  }

  const mode = queryMode(zoom, bbox);
  const token = ++state.token;
  const controller = new AbortController();
  state.controller = controller;
  state.loading = true;
  state.error = "";
  updateStatus();

  try {
    const result = await loadPlaces(bbox, mode, { signal: controller.signal });
    if (token !== state.token) return;
    state.places = result.places;
    rememberWeighStations(result.places);
    state.mode = result.mode;
    state.reduced = result.reduced;
    if (!hazardAreaIsTooWide(zoom, bbox)) {
      try {
        const hazardResult = await loadHazards(bbox, zoom, { signal: controller.signal });
        if (token !== state.token) return;
        state.hazards = hazardResult.hazards;
        state.exits = hazardResult.exits;
      } catch (error) {
        if (error.name === "AbortError" || token !== state.token) return;
        state.hazards = [];
        state.exits = [];
      }
    } else {
      state.hazards = [];
      state.exits = [];
    }
    state.loading = false;
    draw();
    updateStatus();
    paintRouteStops();
  } catch (error) {
    if (error.name === "AbortError" || token !== state.token) return;
    state.loading = false;
    state.error = "The place server is busy. Wait a few seconds and try again.";
    draw();
    updateStatus();
  }
}

function rememberWeighStations(places) {
  for (const place of places) {
    if (place.category !== "weigh_station") continue;
    const index = state.weighStations.findIndex((other) => other.id === place.id);
    if (index === -1) state.weighStations.push(place);
    else state.weighStations[index] = place;
  }
}

async function refreshWeighStations(bbox) {
  if (!state.layers.weigh_station) return;
  const span = Math.max(bbox.north - bbox.south, bbox.east - bbox.west);
  if (map.getZoom() < 7 || span > 6) return;
  try {
    const stations = await loadWeighStations(bbox);
    rememberWeighStations(stations);
    draw();
    updateStatus();
  } catch {
    // Keep any scales already on the map if the scale server is busy.
  }
}

function visiblePlaces() {
  const bounds = map.getBounds().pad(0.05);
  const zoom = map.getZoom();
  const stops = state.layers.truck_stop && zoom >= STOP_MIN_ZOOM
    ? truckStopsInBounds(bounds, zoom, state.truckStops)
    : [];
  const scales = state.layers.weigh_station && zoom >= 7
    ? state.weighStations.filter((place) => bounds.contains([place.lat, place.lon]))
    : [];
  const others = state.places.filter((place) => {
    if (place.category === "truck_stop" || place.category === "weigh_station") return false;
    if (!state.layers[place.category]) return false;
    const category = categoryById(place.category);
    const minZoom = category?.queries?.[0]?.minZoom ?? MIN_ZOOM;
    if (zoom < minZoom) return false;
    return bounds.contains([place.lat, place.lon]);
  });
  return [...stops, ...scales, ...others];
}

function visibleHazards() {
  const zoom = map.getZoom();
  const bounds = map.getBounds().pad(0.05);
  return state.hazards.filter((hazard) => {
    if (!state.layers[hazard.category]) return false;
    const category = categoryById(hazard.category);
    const minZoom = category?.queries?.[0]?.minZoom ?? HAZARD_MIN_ZOOM;
    if (zoom < minZoom) return false;
    if (hazard.category === "restricted_road" && hazard.tags.highway === "service" && zoom < 14) {
      return false;
    }
    // A tilted driving view can see miles ahead. Keep bridge badges
    // on the nearby road instead of letting them float in from far away.
    const focus = state.driver || { lat: (bounds.getSouth() + bounds.getNorth()) / 2, lon: (bounds.getWest() + bounds.getEast()) / 2 };
    if (hazard.category === "low_clearance" && metersBetween(focus, hazard) > 4500) return false;
    return bounds.contains([hazard.lat, hazard.lon]);
  });
}

function nextExitId() {
  if (!nav.isNavigating?.()) return null;
  const fix = state.driver || nav.driverFix?.();
  if (!fix) return null;
  let best = null;
  for (const exit of state.exits) {
    const meters = metersBetween(fix, exit);
    if (meters > 4000) continue;
    if (!best || meters < best.meters) best = { id: exit.id, meters };
  }
  return best?.id || null;
}

function visibleExits() {
  // Exit badges wait until zoom 14. Closer in, keep one badge per
  // exit number so 418A on both sides of the freeway does not stack.
  if (map.getZoom() < 14) return [];
  const bounds = map.getBounds().pad(0.02);
  const kept = [];
  for (const exit of state.exits) {
    if (!bounds.contains([exit.lat, exit.lon])) continue;
    const duplicate = kept.find(
      (other) => other.tags.ref === exit.tags.ref && Math.abs(other.lat - exit.lat) < 0.01 && Math.abs(other.lon - exit.lon) < 0.01
    );
    if (!duplicate) kept.push(exit);
  }
  return kept;
}

function selectFeature(place, options = {}) {
  hideSearchResults();
  nav.closePlanner?.();
  state.selectedId = place.id;
  if (nearbyStops) nearbyStops.hidden = true;
  draw();
  const origin = state.driver || nav.driverFix?.();
  const live = withLiveInfo(place);
  showDetails(
    live,
    () => {
      state.selectedId = null;
      draw();
      paintNearbyStops();
    },
    (selected) => {
      nav.navigateToPlace(selected);
    },
    {
      distanceText: origin ? `${formatDistance(metersBetween(origin, place))} away` : "",
      saved: isFavorite(place),
      dieselPrice: live.report?.dieselPrice || "",
      parkingSpaces: live.report?.parkingSpaces || "",
      showers: live.report?.showers || "",
      scaleStatus: live.scaleStatus,
      scaleReport: live.scaleReport,
      formatReportAge,
      keepReportOpen: Boolean(options.keepReportOpen),
      onSave(selected) {
        toggleFavorite({
          id: selected.id,
          lat: selected.lat,
          lon: selected.lon,
          label: formatPlace(selected).title,
          tags: selected.tags,
          category: selected.category,
        });
        selectFeature(place);
      },
      onReport(selected, values) {
        const patch = {};
        const diesel = Number(values.dieselPrice);
        const parking = Number(values.parkingSpaces);
        if (Number.isFinite(diesel) && diesel > 0) patch.dieselPrice = diesel;
        if (Number.isFinite(parking) && parking >= 0 && values.parkingSpaces !== "") patch.parkingSpaces = parking;
        if (values.showers === "yes" || values.showers === "no") patch.showers = values.showers;
        saveReport(place.id, patch);
        paintNearbyStops();
        selectFeature(place, { keepReportOpen: true });
      },
      onScale(selected, status) {
        markScale(place, status);
        selectFeature(place);
      },
    }
  );
}

function withLiveInfo(place) {
  const merged = mergeNearbyTags(place);
  const report = loadReportSafe(place.id);
  const parking = parkingLabel({ ...merged, category: place.category });
  const diesel = dieselLabel(merged, areaDieselPrice(merged));
  const showers = report?.showers === "yes" ? "Showers" : report?.showers === "no" ? "No showers" : showerLabel(merged.tags);
  const scaleReport = place.category === "weigh_station" ? scaleStatus(place.id) : null;
  return {
    ...merged,
    report,
    scaleStatus: scaleReport?.status || "",
    scaleReport,
    tags: {
      ...merged.tags,
      parking_label: parking,
      diesel_label: diesel.text,
      shower_label: showers,
    },
  };
}

function liveStopInfo(place) {
  const live = withLiveInfo(place);
  return {
    diesel: live.tags.diesel_label,
    parking: live.tags.parking_label,
    showers: live.tags.shower_label || "",
  };
}

function mergeNearbyTags(place) {
  const live = state.places.find((other) => other.category === place.category && metersBetween(other, place) < 140);
  if (!live) return place;
  return { ...place, tags: { ...place.tags, ...live.tags } };
}

function loadReportSafe(id) {
  try {
    return JSON.parse(localStorage.getItem("truckers-map-driver-reports") || "{}")[id] || null;
  } catch {
    return null;
  }
}

let driverWatchId = null;

function watchDriver() {
  if (driverWatchId != null || !navigator.geolocation) return;
  driverWatchId = navigator.geolocation.watchPosition(
    (position) => {
      const fix = { lat: position.coords.latitude, lon: position.coords.longitude };
      state.driver = fix;
      nav.rememberLocation?.(fix);
      checkScales(fix);
    },
    () => {},
    { enableHighAccuracy: false, maximumAge: 15000, timeout: 20000 }
  );
}

function checkScales(fix) {
  const stations = [...state.places, ...visiblePlaces()].filter((place) => place.category === "weigh_station");
  const nearby = nearbyScales(stations, fix);
  const seen = new Set();
  for (const hit of nearby) {
    seen.add(hit.place.id);
    const update = passByUpdate(scalePass, hit.place, hit.meters);
    if (update.action === "show") showScaleAlert(hit.place);
    if (update.action === "left-open") markScale(hit.place, "open");
  }
  for (const [id, record] of [...scalePass.entries()]) {
    if (seen.has(id) || !record.inside) continue;
    const place = stations.find((item) => item.id === id);
    if (!place) continue;
    const update = passByUpdate(scalePass, place, metersBetween(fix, place));
    if (update.action === "left-open") markScale(place, "open");
  }
  if (activeScale && metersBetween(fix, activeScale) > 1000) hideScaleAlert();
}

function showScaleAlert(place) {
  if (!scaleAlert) return;
  activeScale = place;
  const report = scaleStatus(place.id);
  scaleAlert.hidden = false;
  scaleAlert.classList.toggle("is-closed", report.status === "closed");
  scaleAlertTitle.textContent = formatPlace(place).title || "Weigh station";
  scaleAlertStatus.textContent = report.status === "closed" ? "CLOSED" : "OPEN";
  const when = document.querySelector("#scale-alert-when");
  if (when) when.textContent = report.summary;
}

function hideScaleAlert() {
  if (scaleAlert) scaleAlert.hidden = true;
  activeScale = null;
}

function markScale(place, status) {
  saveScaleReport(place.id, status);
  const record = scalePass.get(place.id);
  if (record && status === "closed") record.closedTapped = true;
  if (activeScale?.id === place.id) showScaleAlert(place);
  draw();
}

scaleOpenButton?.addEventListener("click", () => {
  if (activeScale) markScale(activeScale, "open");
});
scaleClosedButton?.addEventListener("click", () => {
  if (activeScale) markScale(activeScale, "closed");
});
loadDieselPrices()
  .then(() => {
    paintNearbyStops();
    draw();
  })
  .catch(() => {});

function withScalePin(place) {
  if (place.category !== "weigh_station") return place;
  const report = scaleStatus(place.id);
  return { ...place, scaleStatus: report.status, scaleReported: report.source === "driver" };
}

function draw() {
  renderMarkers(markers, visiblePlaces().map(withScalePin), state.selectedId, selectFeature);
  renderHazards(hazardLayer, visibleHazards(), visibleExits(), state.selectedId, selectFeature, nextExitId());
}

function updateStatus() {
  retryButton.hidden = !state.error;
  if (state.loading) {
    const stops = countVisible().truck_stop || 0;
    if (stops) setStatus(`${stops} stops · Loading parking and scales…`);
    else if (state.driver) setStatus("Nearby truck stops are listed. Loading parking and scales…");
    else setStatus("Loading nearby stops…");
    return;
  }
  if (state.error) {
    setStatus(state.error);
    return;
  }
  if (map.getZoom() < STOP_MIN_ZOOM) {
    setStatus("Zoom in to see truck stops.");
    return;
  }
  if (areaIsTooWide(map.getZoom(), boundsToBbox(map.getBounds()))) {
    const stops = countVisible().truck_stop || 0;
    const scales = countVisible().weigh_station || 0;
    if (scales) setStatus(withNearbyStatus(`${stops} stops · ${scales} weigh station${scales === 1 ? "" : "s"}`));
    else setStatus(withNearbyStatus(stops ? `${stops} stops · Zoom in for parking and scales.` : "Zoom in for parking and scales."));
    return;
  }
  if (!Object.values(state.layers).some(Boolean)) {
    setStatus("All layers are off. Tap a filter or Layers.");
    return;
  }
  const counts = countVisible();
  const total = Object.values(counts).reduce((sum, value) => sum + value, 0);
  if (total === 0) {
    setStatus(state.driver ? "Nearby truck stops are listed. Zoom out for highway stops." : "No truck stops in this view. Zoom out toward the highway.");
    return;
  }
  const parts = [];
  for (const category of CATEGORIES) {
    if (category.kind !== "place") continue;
    if (!state.layers[category.id] || !counts[category.id]) continue;
    parts.push(`${counts[category.id]} ${statusWord(category, counts[category.id])}`);
  }
  setStatus(withNearbyStatus(parts.join(" · ") || "No truck stops in this view."));
}

function statusWord(category, count) {
  const words = {
    truck_stop: count === 1 ? "stop" : "stops",
    weigh_station: count === 1 ? "weigh station" : "weigh stations",
    rest_area: count === 1 ? "rest area" : "rest areas",
    parking: "parking",
    fuel: "fuel stops",
    truck_repair: count === 1 ? "repair shop" : "repair shops",
  };
  return words[category.id] || category.shortLabel.toLowerCase();
}

function countVisible() {
  const counts = {};
  for (const category of CATEGORIES) counts[category.id] = 0;
  for (const place of visiblePlaces()) {
    if (counts[place.category] != null) counts[place.category] += 1;
  }
  for (const hazard of visibleHazards()) {
    if (counts[hazard.category] != null) counts[hazard.category] += 1;
  }
  return counts;
}

function setStatus(text) {
  statusEl.textContent = text;
}

let suggestTimer = 0;
let suggestToken = 0;
let suggestController = null;
let lastSuggestions = [];
let activeSuggestion = -1;

function searchBias() {
  const origin = state.driver || nav.driverFix?.();
  const bounds = map.getBounds?.();
  const center = bounds
    ? { lat: (bounds.getSouth() + bounds.getNorth()) / 2, lon: (bounds.getWest() + bounds.getEast()) / 2 }
    : origin;
  return {
    bbox: boundsToBbox(map.getBounds()),
    lat: origin?.lat ?? center?.lat,
    lon: origin?.lon ?? center?.lon,
  };
}

function localSuggestions(query) {
  return localStopSuggestions(query, truckStopCatalog(), state.driver || nav.driverFix?.(), 4);
}

function paintTruckChip() {
  if (!truckChip) return;
  const truck = loadTruckProfile();
  truckChip.textContent = `${truck.heightFt}'${truck.heightIn}" · ${Math.round(truck.weightLb).toLocaleString()} lb`;
  truckChip.title = formatProfileSummary(truck);
}

function showSavedPlaces() {
  const favorites = loadFavorites();
  let recents = [];
  try {
    recents = JSON.parse(localStorage.getItem("truckers-map-recents")) || [];
  } catch {
    recents = [];
  }
  const rows = [
    ...favorites.map((item) => ({ ...item, subtitle: "Saved" })),
    ...recents
      .filter((item) => item?.label && Number.isFinite(item.lat))
      .map((item) => ({ ...item, title: item.label, subtitle: "Recent" })),
  ];
  if (!rows.length) {
    hideSearchResults();
    return;
  }
  showSearchResults(rows.slice(0, 6), "");
  const heading = document.createElement("li");
  heading.className = "search-heading";
  heading.textContent = "Saved and recent";
  searchResults.prepend(heading);
}

function onSearchInput() {
  const query = searchInput.value.trim();
  hideDetails();
  activeSuggestion = -1;
  if (query.length < 2) {
    lastSuggestions = [];
    hideSearchResults();
    return;
  }
  const preview = rankSuggestions(query, mergeSuggestions(localSuggestions(query), refineSuggestions(lastSuggestions, query)));
  if (preview.length) showSearchResults(preview, query);
  clearTimeout(suggestTimer);
  suggestTimer = setTimeout(() => refreshSuggestions(query), 220);
}

async function refreshSuggestions(query) {
  const token = ++suggestToken;
  suggestController?.abort();
  suggestController = new AbortController();
  try {
    const remote = await suggestPlaces(query, { ...searchBias(), signal: suggestController.signal });
    if (token !== suggestToken || searchInput.value.trim() !== query) return;
    lastSuggestions = remote;
    const results = rankSuggestions(query, mergeSuggestions(localSuggestions(query), remote));
    if (!results.length) {
      hideSearchResults();
      setStatus("No matches yet. Keep typing the street and city.");
      return;
    }
    showSearchResults(results, query);
    setStatus("Tap an address to use it, or Go to start from your location.");
  } catch (error) {
    if (error.name === "AbortError") return;
    const local = localSuggestions(query);
    if (local.length) showSearchResults(local, query);
    else setStatus("Keep typing, or tap Search.");
  }
}

function onSearchKey(event) {
  const buttons = [...searchResults.querySelectorAll(".search-pick")];
  if (event.key === "Escape") {
    hideSearchResults();
    return;
  }
  if (!buttons.length) return;
  if (event.key === "ArrowDown" || event.key === "ArrowUp") {
    event.preventDefault();
    const step = event.key === "ArrowDown" ? 1 : -1;
    activeSuggestion = (activeSuggestion + step + buttons.length) % buttons.length;
    buttons.forEach((button, index) => button.classList.toggle("is-active", index === activeSuggestion));
    buttons[activeSuggestion].focus();
    return;
  }
  if (event.key === "Enter" && activeSuggestion >= 0 && lastSuggestions[activeSuggestion]) {
    event.preventDefault();
    chooseSuggestion(lastSuggestions[activeSuggestion]);
  }
}

async function onSearch(event) {
  event.preventDefault();
  const query = searchInput.value;
  if (!query.trim()) return;
  hideDetails();
  const highlighted = searchResults.querySelector(".search-pick.is-active");
  if (highlighted) {
    highlighted.click();
    return;
  }
  setStatus("Searching…");
  try {
    const results = rankSuggestions(
      query,
      mergeSuggestions(localSuggestions(query), await searchPlaces(query, boundsToBbox(map.getBounds())))
    );
    if (results.length === 0) {
      hideSearchResults();
      setStatus("No matches. Try a city and state, like Amarillo, TX.");
      return;
    }
    lastSuggestions = results;
    showSearchResults(results, query);
    if (results.length === 1) chooseSuggestion(results[0]);
    setStatus("Tap the place to see it, or Go to start from your location.");
  } catch (error) {
    hideSearchResults();
    setStatus(error.message || "Search failed.");
  }
}

function showSearchResults(results, query = searchInput.value) {
  searchResults.replaceChildren();
  lastSuggestions = results;
  for (const result of results) {
    const item = document.createElement("li");
    item.className = "search-hit";
    item.setAttribute("role", "option");
    const button = document.createElement("button");
    button.type = "button";
    button.className = "search-pick";
    const title = document.createElement("strong");
    title.innerHTML = highlightMatch(result.title || result.label, query);
    const subtitle = document.createElement("span");
    subtitle.textContent = result.subtitle || result.label;
    button.append(title, subtitle);
    button.addEventListener("click", () => chooseSuggestion(result));
    const go = document.createElement("button");
    go.type = "button";
    go.className = "search-go";
    go.textContent = "Go";
    go.addEventListener("click", () => {
      hideSearchResults();
      searchInput.value = shortPlaceLabel(result);
      nav.navigateToPlace(result);
    });
    item.append(button, go);
    searchResults.appendChild(item);
  }
  searchResults.hidden = results.length === 0;
  searchInput.setAttribute("aria-expanded", String(results.length > 0));
  if (results.length && nearbyStops) nearbyStops.hidden = true;
}

function shortPlaceLabel(result) {
  return [result.title, result.subtitle].filter(Boolean).join(", ") || result.label;
}

function chooseSuggestion(result) {
  searchInput.value = shortPlaceLabel(result);
  hideSearchResults();
  goTo(result);
}

function highlightMatch(text, query) {
  const safe = escapeHtml(text || "");
  const tokens = String(query || "")
    .trim()
    .split(/\s+/)
    .filter((token) => token.length >= 2)
    .map((token) => token.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  if (!tokens.length) return safe;
  return safe.replace(new RegExp(`(^|[^a-z0-9])(${tokens.join("|")})`, "ig"), "$1<mark>$2</mark>");
}

function escapeHtml(text) {
  return String(text)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function hideSearchResults() {
  searchResults.hidden = true;
  searchResults.replaceChildren();
  searchInput.setAttribute("aria-expanded", "false");
  activeSuggestion = -1;
  paintNearbyStops();
}

function goTo(result) {
  const city = ["city", "town", "village", "administrative", "municipality"].includes(result.kind);
  map.flyTo([result.lat, result.lon], city ? 9 : 13);
}

function registerServiceWorker() {
  if (!("serviceWorker" in navigator)) return;
  const local = location.hostname === "localhost" || location.hostname === "127.0.0.1";
  if (local) {
    // Live Server should always show the files just saved, not an old cache.
    navigator.serviceWorker.getRegistrations().then((registrations) => {
      for (const registration of registrations) registration.unregister();
    });
    return;
  }
  navigator.serviceWorker.register("./sw.js").catch((error) => {
    console.warn("Service worker was not installed.", error);
  });
}
