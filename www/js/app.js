// Wires the map, the layer buttons, search, and "find me" together.
// Start here if you want to see how a tap becomes a place card.

import { CATEGORIES } from "./categories.js";
import { DEBOUNCE_MS, DEFAULT_VIEW, MIN_ZOOM } from "./config.js";
import { searchPlaces } from "./geocode.js";
import { hideDetails, showDetails } from "./details.js";
import { boundsToBbox, createMap, createMarkerLayer, createRouteLayer, renderMarkers } from "./map.js";
import { createNavUi } from "./nav-ui.js";
import { areaIsTooWide, loadPlaces, queryMode } from "./overpass.js";

const statusEl = document.querySelector("#status");
const retryButton = document.querySelector("#retry-btn");
const searchForm = document.querySelector("#search-form");
const searchInput = document.querySelector("#search-input");
const searchResults = document.querySelector("#search-results");
const locateButton = document.querySelector("#locate-btn");
const layerRoot = document.querySelector("#layer-toggles");

const state = {
  layers: loadLayers(),
  places: [],
  selectedId: null,
  loading: false,
  error: "",
  reduced: false,
  mode: "trucks",
  token: 0,
  controller: null,
};

const map = createMap(document.querySelector("#map"), DEFAULT_VIEW);
const markers = createMarkerLayer(map);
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
document.addEventListener("keydown", (event) => {
  if (event.key === "Escape") {
    hideSearchResults();
    hideDetails();
    if (!nav.isNavigating()) nav.closePlanner();
  }
});

let refreshTimer = null;
function scheduleRefresh() {
  clearTimeout(refreshTimer);
  refreshTimer = setTimeout(refresh, DEBOUNCE_MS);
}

// The map's first view does not always fire moveend after we
// start listening, so ask for places once on startup too.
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
      saved && typeof saved[category.id] === "boolean" ? saved[category.id] : true;
  }
  return layers;
}

function buildLayerButtons() {
  layerRoot.replaceChildren();
  for (const category of CATEGORIES) {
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
        const selected = state.places.find((place) => place.id === state.selectedId);
        if (selected && !state.layers[selected.category]) hideDetails();
      }
      paintLayers();
      draw();
      updateStatus();
    });
    layerRoot.appendChild(button);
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

function draw() {
  renderMarkers(markers, visiblePlaces(), state.selectedId, (place) => {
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
  });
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
    setStatus("All layers are off. Tap one to show places.");
    return;
  }
  const counts = countVisible();
  const total = counts.truck_stop + counts.fuel + counts.parking;
  if (total === 0) {
    setStatus("Nothing tagged in this view. Try a highway, or zoom out one step.");
    return;
  }
  const parts = [];
  if (state.layers.truck_stop) {
    const count = counts.truck_stop;
    parts.push(`${count} truck stop${count === 1 ? "" : "s"}`);
  }
  if (state.layers.fuel) parts.push(`${counts.fuel} fuel`);
  if (state.layers.parking) parts.push(`${counts.parking} parking`);
  let text = parts.join(" · ");
  if (state.reduced && state.layers.fuel) {
    text += " · Full fuel list skipped — the data server was busy.";
  } else if (state.mode === "trucks" && state.layers.fuel) {
    text += " · Zoom in to load every fuel station.";
  }
  setStatus(text);
}

function countVisible() {
  const counts = { truck_stop: 0, fuel: 0, parking: 0 };
  for (const place of visiblePlaces()) {
    if (counts[place.category] != null) counts[place.category] += 1;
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
  // Zoom 13 shows a highway exit and is close enough to load places.
  map.flyTo([result.lat, result.lon], 13);
}

function registerServiceWorker() {
  if (!("serviceWorker" in navigator)) return;
  navigator.serviceWorker.register("./sw.js").catch((error) => {
    console.warn("Service worker was not installed.", error);
  });
}
