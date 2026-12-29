// Wires the map, the layer buttons, search, and "find me" together.
// Start here if you want to see how a tap becomes a place card.

import { CATEGORIES, categoryById } from "./categories.js";
import { DEBOUNCE_MS, DEFAULT_VIEW, HAZARD_MIN_ZOOM, MIN_ZOOM } from "./config.js";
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
import { createNavUi } from "./nav-ui.js";
import { areaIsTooWide, hazardAreaIsTooWide, loadHazards, loadPlaces, queryMode } from "./overpass.js";

const statusEl = document.querySelector("#status");
const retryButton = document.querySelector("#retry-btn");
const searchForm = document.querySelector("#search-form");
const searchInput = document.querySelector("#search-input");
const searchResults = document.querySelector("#search-results");
const locateButton = document.querySelector("#locate-btn");
const layerRoot = document.querySelector("#layer-toggles");
const layersButton = document.querySelector("#layers-btn");
const layersDrawer = document.querySelector("#layers-drawer");

const state = {
  layers: loadLayers(),
  places: [],
  hazards: [],
  exits: [],
  selectedId: null,
  loading: false,
  error: "",
  reduced: false,
  mode: "trucks",
  token: 0,
  controller: null,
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
});

buildLayerButtons();
map.on("moveend", scheduleRefresh);
map.on("click", () => {
  hideSearchResults();
  hideDetails();
});
map.on("locationerror", () => {
  state.error = "";
  setStatus("Location is unavailable. Search for a city instead.");
});

searchForm.addEventListener("submit", onSearch);
locateButton.addEventListener("click", () => {
  hideSearchResults();
  if (nav.isNavigating()) return;
  setStatus("Finding your location…");
  map.locate({
    setView: true,
    maxZoom: 14,
    enableHighAccuracy: true,
    timeout: 12000,
  });
});
retryButton.addEventListener("click", () => {
  state.error = "";
  refresh();
});
layersButton.addEventListener("click", () => {
  const open = layersDrawer.hidden;
  layersDrawer.hidden = !open;
  layersButton.setAttribute("aria-expanded", String(open));
});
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
        draw();
        updateStatus();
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
  return state.places.filter((place) => {
    if (!state.layers[place.category]) return false;
    return bounds.contains([place.lat, place.lon]);
  });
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
    setStatus("Looking up places in this area… this can take a few seconds.");
    return;
  }
  if (state.error) {
    setStatus(state.error);
    return;
  }
  if (areaIsTooWide(map.getZoom(), boundsToBbox(map.getBounds()))) {
    setStatus(`Zoom in to load places. Places start at zoom ${MIN_ZOOM}.`);
    return;
  }
  if (!Object.values(state.layers).some(Boolean)) {
    setStatus("All layers are off. Tap Layers to show places.");
    return;
  }
  const counts = countVisible();
  const total = Object.values(counts).reduce((sum, value) => sum + value, 0);
  if (total === 0) {
    setStatus("Nothing tagged in this view. Try a highway, or zoom out one step.");
    return;
  }
  const parts = [];
  for (const category of CATEGORIES) {
    if (!state.layers[category.id] || !counts[category.id]) continue;
    parts.push(`${counts[category.id]} ${category.shortLabel.toLowerCase()}`);
  }
  let text = parts.join(" · ");
  if (state.reduced && state.layers.fuel) {
    text += " · Full fuel list skipped — the data server was busy.";
  } else if (state.mode === "trucks" && state.layers.fuel) {
    text += " · Zoom in to load every fuel station.";
  }
  if (map.getZoom() < 14 && state.layers.low_clearance) {
    text += " · Zoom in for low-clearance badges.";
  }
  setStatus(text);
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
    setStatus("Pick a match below.");
  } catch (error) {
    hideSearchResults();
    setStatus(error.message || "Search failed.");
  }
}

function showSearchResults(results) {
  searchResults.replaceChildren();
  for (const result of results) {
    const item = document.createElement("li");
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = result.label;
    button.addEventListener("click", () => {
      hideSearchResults();
      goTo(result);
    });
    item.appendChild(button);
    searchResults.appendChild(item);
  }
  searchResults.hidden = false;
}

function hideSearchResults() {
  searchResults.hidden = true;
  searchResults.replaceChildren();
}

function goTo(result) {
  map.flyTo([result.lat, result.lon], 13);
}

function registerServiceWorker() {
  if (!("serviceWorker" in navigator)) return;
  navigator.serviceWorker.register("./sw.js").catch((error) => {
    console.warn("Service worker was not installed.", error);
  });
}
