// Wires the map, the layer buttons, search, and "find me" together.
// Start here if you want to see how a tap becomes a place card.

import { CATEGORIES, categoryById } from "./categories.js";
import { DEBOUNCE_MS, DEFAULT_VIEW, HAZARD_MIN_ZOOM, MIN_ZOOM, STOP_MIN_ZOOM } from "./config.js";
import { searchPlaces } from "./geocode.js";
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
import { areaIsTooWide, hazardAreaIsTooWide, loadHazards, loadPlaces, queryMode } from "./overpass.js";
import { formatPlace, nearestTruckStops, placesAlongRoute } from "./places.js";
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

const state = {
  layers: loadLayers(),
  places: [],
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

const map = await createMap(document.querySelector("#map"), DEFAULT_VIEW);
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
});

buildLayerButtons();
buildQuickFilters();
buildBasemapTabs();
map.on("style", () => {
  draw();
});
map.on("moveend", () => {
  draw();
  updateStatus();
  scheduleRefresh();
});
map.on("click", () => {
  hideSearchResults();
  hideDetails();
});
map.on("locationerror", () => {
  state.error = "";
  setStatus("Location is unavailable. Search for a city instead.");
});

searchForm.addEventListener("submit", onSearch);
function centerOnDriver() {
  if (nav.isNavigating()) return;
  setStatus("Finding your location…");
  map.locate({
    setView: true,
    maxZoom: 13,
    enableHighAccuracy: true,
    timeout: 12000,
    onLocated(fix) {
      state.driver = fix;
      nav.rememberLocation?.(fix);
      paintNearbyStops();
    },
  });
}

function paintNearbyStops() {
  if (!nearbyStops || !nearbyStopList) return;
  if (!state.driver || nav.isNavigating()) {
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
    button.querySelector("span").textContent = formatDistance(hit.meters);
    button.addEventListener("click", () => selectFeature(hit.place));
    nearbyStopList.appendChild(button);
  }
  nearbyStops.hidden = hits.length === 0;
  if (hits.length && state.loading) {
    setStatus(`${hits.length} nearby stops · Loading parking and scales…`);
  }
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

let refreshTimer = null;
function scheduleRefresh() {
  clearTimeout(refreshTimer);
  refreshTimer = setTimeout(refresh, DEBOUNCE_MS);
}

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
scheduleRefresh();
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
  if (loadBasemap() === "satellite") map.setBasemap?.("satellite");
  paintBasemapTabs();
}

function paintQuickFilters() {
  for (const button of quickFilters.querySelectorAll("button")) {
    const on = Boolean(state.layers[button.dataset.quick]);
    button.classList.toggle("is-on", on);
    button.setAttribute("aria-pressed", String(on));
  }
}

function paintRouteStops() {
  const route = nav.currentRoute?.();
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

function visiblePlaces() {
  const bounds = map.getBounds().pad(0.05);
  const zoom = map.getZoom();
  const stops = state.layers.truck_stop && zoom >= STOP_MIN_ZOOM
    ? truckStopsInBounds(bounds, zoom, state.truckStops)
    : [];
  const others = state.places.filter((place) => {
    if (place.category === "truck_stop") return false;
    if (!state.layers[place.category]) return false;
    return bounds.contains([place.lat, place.lon]);
  });
  return [...stops, ...others];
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
    return bounds.contains([hazard.lat, hazard.lon]);
  });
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

function selectFeature(place) {
  hideSearchResults();
  nav.closePlanner?.();
  state.selectedId = place.id;
  draw();
  showDetails(
    place,
    () => {
      state.selectedId = null;
      draw();
    },
    (selected) => {
      nav.navigateToPlace(selected);
    }
  );
}

function draw() {
  renderMarkers(markers, visiblePlaces(), state.selectedId, selectFeature);
  renderHazards(hazardLayer, visibleHazards(), visibleExits(), state.selectedId, selectFeature);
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
    setStatus(stops ? `${stops} stops · Zoom in for parking and scales.` : "Zoom in for parking and scales.");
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
    parts.push(`${counts[category.id]} ${category.shortLabel.toLowerCase()}`);
  }
  setStatus(parts.join(" · ") || "No truck stops in this view.");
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

async function onSearch(event) {
  event.preventDefault();
  const query = searchInput.value;
  if (!query.trim()) return;
  hideDetails();
  setStatus("Searching…");
  try {
    const results = await searchPlaces(query, boundsToBbox(map.getBounds()));
    if (results.length === 0) {
      hideSearchResults();
      setStatus("No matches. Try a city and state, like Amarillo, TX.");
      return;
    }
    if (results.length === 1) {
      hideSearchResults();
      goTo(results[0]);
      return;
    }
    showSearchResults(results);
    setStatus("Pick a place, or navigate there.");
  } catch (error) {
    hideSearchResults();
    setStatus(error.message || "Search failed.");
  }
}

function showSearchResults(results) {
  searchResults.replaceChildren();
  for (const result of results) {
    const item = document.createElement("li");
    item.className = "search-hit";
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = result.label;
    button.addEventListener("click", () => {
      hideSearchResults();
      goTo(result);
    });
    const go = document.createElement("button");
    go.type = "button";
    go.className = "search-go";
    go.textContent = "Go";
    go.addEventListener("click", () => {
      hideSearchResults();
      nav.navigateToPlace(result);
    });
    item.append(button, go);
    searchResults.appendChild(item);
  }
  searchResults.hidden = false;
}

function hideSearchResults() {
  searchResults.hidden = true;
  searchResults.replaceChildren();
}

function goTo(result) {
  const city = ["city", "town", "village", "administrative", "municipality"].includes(result.kind);
  map.flyTo([result.lat, result.lon], city ? 9 : 13);
}

function registerServiceWorker() {
  if (!("serviceWorker" in navigator)) return;
  navigator.serviceWorker.register("./sw.js").catch((error) => {
    console.warn("Service worker was not installed.", error);
  });
}
