// Route planner, turn list, and live / simulated navigation.
// Routing stays in routing.js. Math stays in nav.js. This file
// owns the buttons, the GPS watch, and the spoken prompts.

import {
  NAV_FOLLOW_ZOOM,
  OFF_ROUTE_HITS,
  OFF_ROUTE_METERS,
  REROUTE_COOLDOWN_MS,
  ROUTE_DISCLAIMER,
  SIMULATE_SPEEDUP,
  SIMULATE_TICK_MS,
} from "./config.js";
import {
  cameraModeForZoom,
  formatDistance,
  formatDuration,
  formatEtaClock,
  formatManeuver,
  formatSpeedMph,
  nextTravelHeading,
  pointAtDistance,
  progressAlongRoute,
  routeCruiseMps,
  routeLengthMeters,
  routeProgressRatio,
  speedFromFixes,
  streetLabel,
  voicePrompt,
} from "./nav.js";
import { pickBestPlace, rankSuggestions, refineSuggestions, suggestPlaces } from "./geocode.js";
import { fetchRoute } from "./routing.js";
import { checkRouteRestrictions } from "./restrictions.js";
import { lookupSpeedLimit } from "./speedlimit.js";
import {
  constructionDelaySeconds,
  isSlowTraffic,
  loadRouteConstruction,
  nextZoneAhead,
  trafficDelaySeconds,
} from "./traffic.js";
import {
  formatProfileSummary,
  loadTruckProfile,
  saveTruckProfile,
} from "./truck-profile.js";

const ICONS = {
  depart: "↑",
  arrive: "●",
  left: "↰",
  right: "↱",
  "slight-left": "↖",
  "slight-right": "↗",
  straight: "↑",
  uturn: "↩",
  merge: "↗",
  ramp: "↗",
  "fork-left": "↖",
  "fork-right": "↗",
  roundabout: "↻",
};

export function createNavUi(options) {
  const {
    map,
    routeLayer,
    searchPlaces,
    boundsToBbox,
    hideDetails,
    setStatus,
    onRouteChange,
    onNavFix,
  } = options;

  const directionsButton = document.querySelector("#directions-btn");
  const panel = document.querySelector("#route-panel");
  const startInput = document.querySelector("#route-start");
  const destInput = document.querySelector("#route-dest");
  const destSuggest = document.querySelector("#route-suggest");
  const recentsBox = document.querySelector("#route-recents");
  const recentsList = document.querySelector("#route-recent-list");
  const planButton = document.querySelector("#route-plan");
  const addStopButton = document.querySelector("#route-add-stop");
  const stopFields = document.querySelector("#route-stop-fields");
  const clearButton = document.querySelector("#route-clear");
  const summary = document.querySelector("#route-summary");
  const disclaimer = document.querySelector("#route-disclaimer");
  const stepsToggle = document.querySelector("#route-steps-toggle");
  const stepsList = document.querySelector("#route-steps");
  const startNavButton = document.querySelector("#route-start-nav");
  const routeError = document.querySelector("#route-error");
  const banner = document.querySelector("#nav-banner");
  const navIcon = document.querySelector("#nav-icon");
  const navDistance = document.querySelector("#nav-distance");
  const navInstruction = document.querySelector("#nav-instruction");
  const navRemaining = document.querySelector("#nav-remaining");
  const navEta = document.querySelector("#nav-eta");
  const navStreet = document.querySelector("#nav-street");
  const navThen = document.querySelector("#nav-then");
  const navNext = document.querySelector("#nav-next");
  const navNextIcon = document.querySelector("#nav-next-icon");
  const navNextDistance = document.querySelector("#nav-next-distance");
  const navAlert = document.querySelector("#nav-alert");
  const navLimit = document.querySelector("#nav-limit");
  const navLimitValue = document.querySelector("#nav-limit-value");
  const navProgressBar = document.querySelector("#nav-progress-bar");
  const navSpeed = document.querySelector("#nav-speed");
  const navSpeedValue = document.querySelector("#nav-speed-value");
  const routeProfile = document.querySelector("#route-profile");
  const routeWarnings = document.querySelector("#route-warnings");
  const routeTraffic = document.querySelector("#route-traffic");
  const truckButton = document.querySelector("#truck-btn");
  const truckPanel = document.querySelector("#truck-panel");
  const truckSave = document.querySelector("#truck-save");
  const truckClose = document.querySelector("#truck-close");
  const truckTitle = document.querySelector("#truck-panel-title");
  const truckSummary = document.querySelector("#truck-summary");
  const navBar = document.querySelector("#nav-bar");
  const overviewButton = document.querySelector("#nav-overview");
  const recenterButton = document.querySelector("#nav-recenter");
  const viewButton = document.querySelector("#nav-view");
  const voiceButton = document.querySelector("#nav-voice");
  const layersNavButton = document.querySelector("#nav-layers");
  const settingsButton = document.querySelector("#nav-settings");
  const endButton = document.querySelector("#nav-end");
  const voiceSheet = document.querySelector("#voice-sheet");
  const voiceOnButton = document.querySelector("#voice-on");
  const voiceOffButton = document.querySelector("#voice-off");
  const layersDrawer = document.querySelector("#layers-drawer");
  const layersButton = document.querySelector("#layers-btn");
  const topbar = document.querySelector(".topbar");
  const bottombar = document.querySelector(".bottombar");

  const state = {
    start: null,
    end: null,
    route: null,
    planning: false,
    navigating: false,
    simulating: false,
    follow: true,
    camera: "close",
    view3d: true,
    ignoreCamera: false,
    cameraLockTimer: null,
    voice: loadVoice(),
    watchId: null,
    simTimer: null,
    simProgress: 0,
    offRouteHits: 0,
    lastRerouteAt: 0,
    spoken: new Set(),
    lastFix: null,
    knownLocation: loadSavedLocation(),
    lastSpeedFix: null,
    headingFix: null,
    travelHeading: null,
    planToken: 0,
    truck: loadTruckProfile(),
    speedLimit: null,
    lastLimitAt: 0,
    lastLimitPoint: null,
    limitController: null,
    routeWarnings: [],
    constructionZones: [],
    slowHits: 0,
    spokenTraffic: new Set(),
  };

  disclaimer.textContent = ROUTE_DISCLAIMER;
  paintTruckForm();
  paintVoice();
  paintCamera();
  paintRecents();

  directionsButton.addEventListener("click", () => {
    hideDetails();
    truckPanel.hidden = true;
    truckButton.setAttribute("aria-expanded", "false");
    if (panel.hidden) openPlanner();
    else closePlanner();
  });
  truckButton.addEventListener("click", () => {
    hideDetails();
    const open = truckPanel.hidden;
    setTruckPanelOpen(open);
    if (open) closePlanner();
  });
  truckClose.addEventListener("click", () => {
    setTruckPanelOpen(false);
  });
  truckSave.addEventListener("click", () => {
    state.truck = saveTruckProfile(readTruckForm());
    paintTruckForm();
    setTruckPanelOpen(false);
    if (state.navigating && state.lastFix && state.end) {
      setStatus("Truck profile saved. Recalculating the route.");
      rerouteFromFix(state.lastFix);
      return;
    }
    setStatus("Truck profile saved. New routes will use these limits.");
  });
  addStopButton.addEventListener("click", () => {
    addStopField();
  });
  planButton.addEventListener("click", () => {
    startTrip();
  });
  for (const input of [startInput, destInput]) {
    input.addEventListener("focus", () => {
      input.select();
    });
    input.addEventListener("keydown", (event) => {
      if (event.key === "Enter") {
        event.preventDefault();
        startTrip();
      }
    });
    if (input === destInput) wireDestinationSuggest(input);
  }
  clearButton.addEventListener("click", () => {
    clearRoute();
  });
  stepsToggle.addEventListener("click", () => {
    const open = stepsList.hidden;
    stepsList.hidden = !open;
    stepsToggle.setAttribute("aria-expanded", String(open));
    stepsToggle.textContent = open ? "Hide turns" : "Show turns";
  });
  startNavButton.addEventListener("click", () => startNavigation(false));
  overviewButton.addEventListener("click", () => {
    setTruckPanelOpen(false);
    if (state.camera === "overview") enterCloseView();
    else enterOverview();
  });
  recenterButton.addEventListener("click", () => {
    closeNavSheets();
    enterCloseView();
  });
  viewButton.addEventListener("click", () => {
    if (!map.supports3d) return;
    closeNavSheets();
    // After Overview or a pan, the map is already flat. The first tap
    // should restore the last driving view, not flip 3D to 2D.
    if (state.camera === "close") state.view3d = !state.view3d;
    enterCloseView();
  });
  voiceButton.addEventListener("click", () => {
    const open = voiceSheet?.hidden !== false;
    closeNavSheets();
    setVoiceSheetOpen(open);
  });
  voiceOnButton?.addEventListener("click", () => setVoice(true));
  voiceOffButton?.addEventListener("click", () => setVoice(false));
  layersNavButton.addEventListener("click", () => {
    const open = layersDrawer.hidden;
    setTruckPanelOpen(false);
    setLayersOpen(open);
  });
  settingsButton?.addEventListener("click", () => {
    const open = truckPanel.hidden;
    setLayersOpen(false);
    setTruckPanelOpen(open);
  });
  endButton.addEventListener("click", () => stopNavigation());

  map.on("dragstart", () => {
    // MapLibre can fire dragstart while the 3D camera is easing.
    // Only a real finger/mouse drag should leave follow mode.
    if (map.engine === "maplibre" && map.hadUserGesture && !map.hadUserGesture()) return;
    if (state.navigating && !state.ignoreCamera) enterFreeView();
  });
  map.on("zoomend", () => {
    if (!state.navigating || state.ignoreCamera) return;
    // Overview fitBounds and 3D follow both change zoom without a
    // finger on the map. Only a real zoom gesture should leave the
    // current camera mode.
    if (map.engine === "maplibre" && map.hadUserGesture && !map.hadUserGesture()) return;
    // A mouse wheel or zoom button should keep the zoom the driver
    // chose. Follow would otherwise snap the cab camera straight back.
    if (state.camera === "close" || state.camera === "overview") {
      enterFreeView();
    }
  });
  map.on("moveend", () => {
    unlockCameraSoon();
  });

  function loadVoice() {
    return localStorage.getItem("truckers-map-voice") === "1";
  }

  function setVoice(on) {
    state.voice = Boolean(on);
    localStorage.setItem("truckers-map-voice", state.voice ? "1" : "0");
    paintVoice();
    if (!state.voice && window.speechSynthesis) window.speechSynthesis.cancel();
    setVoiceSheetOpen(false);
  }

  function setVoiceSheetOpen(open) {
    if (!voiceSheet) return;
    voiceSheet.hidden = !open;
    voiceButton.setAttribute("aria-expanded", String(open));
  }

  function paintVoice() {
    voiceButton.setAttribute("aria-pressed", String(state.voice));
    voiceButton.querySelector("span").textContent = state.voice ? "Voice on" : "Voice";
    voiceButton.setAttribute("aria-label", "Voice settings");
    voiceOnButton?.classList.toggle("is-on", state.voice);
    voiceOffButton?.classList.toggle("is-on", !state.voice);
  }

  function paintCamera() {
    const following = state.camera === "close";
    const use3d = Boolean(map.supports3d && state.view3d);
    recenterButton.setAttribute("aria-pressed", String(following));
    recenterButton.classList.toggle("is-needed", !following);
    viewButton.setAttribute("aria-pressed", String(following && use3d));
    viewButton.querySelector("span").textContent = use3d ? "3D" : "2D";
    viewButton.setAttribute(
      "aria-label",
      following ? (use3d ? "Switch to 2D view" : "Switch to 3D view") : use3d ? "Return to 3D view" : "Return to 2D view"
    );
    viewButton.disabled = !map.supports3d;
    overviewButton.setAttribute("aria-pressed", String(state.camera === "overview"));
    overviewButton.querySelector("span").textContent = state.camera === "overview" ? "Drive" : "Overview";
  }

  function setTruckPanelOpen(open) {
    truckPanel.hidden = !open;
    truckButton.setAttribute("aria-expanded", String(open && !state.navigating));
    settingsButton?.setAttribute("aria-expanded", String(open && state.navigating));
    truckTitle.textContent = state.navigating ? "Navigation settings" : "Truck profile";
    if (open) paintTruckForm();
  }

  function setLayersOpen(open) {
    layersDrawer.hidden = !open;
    layersButton.setAttribute("aria-expanded", String(open && !state.navigating));
    layersNavButton.setAttribute("aria-expanded", String(open && state.navigating));
  }

  function closeNavSheets() {
    setTruckPanelOpen(false);
    setLayersOpen(false);
    setVoiceSheetOpen(false);
  }

  function driverLatLng() {
    if (state.lastFix) return [state.lastFix.lat, state.lastFix.lon];
    const start = state.route?.coordinates?.[0];
    return start ? [start.lat, start.lon] : null;
  }

  function lockCamera() {
    state.ignoreCamera = true;
    clearTimeout(state.cameraLockTimer);
    state.cameraLockTimer = setTimeout(() => {
      state.ignoreCamera = false;
    }, 700);
  }

  function unlockCameraSoon() {
    clearTimeout(state.cameraLockTimer);
    state.cameraLockTimer = setTimeout(() => {
      state.ignoreCamera = false;
    }, 80);
  }

  function enterCloseView() {
    state.camera = "close";
    state.follow = true;
    paintCamera();
    const at = driverLatLng();
    if (!at) return;
    lockCamera();
    const heading = state.travelHeading ?? state.lastFix?.heading ?? 0;
    const flat = !state.view3d || !map.supports3d;
    if (map.setPov) map.setPov(at[0], at[1], heading, { animate: true, flat });
    else map.setView(at, NAV_FOLLOW_ZOOM, { animate: true });
  }

  function enterOverview() {
    if (!state.route) return;
    state.camera = "overview";
    state.follow = false;
    paintCamera();
    lockCamera();
    map.stopFollow?.();
    routeLayer.fit();
  }

  function enterFreeView() {
    state.camera = "free";
    state.follow = false;
    paintCamera();
    map.stopFollow?.();
  }

  function openPlanner() {
    panel.hidden = false;
    document.body.classList.add("route-open");
    directionsButton.setAttribute("aria-expanded", "true");
    startInput.value = "Current location";
    if (!state.start) useCurrentLocationAsStart({ quiet: true });
    paintRecents();
  }

  function closePlanner() {
    if (state.navigating) return;
    panel.hidden = true;
    document.body.classList.remove("route-open");
    directionsButton.setAttribute("aria-expanded", "false");
  }

  function setRouteError(text) {
    routeError.hidden = !text;
    routeError.textContent = text || "";
  }

  async function useCurrentLocationAsStart({ quiet } = {}) {
    startInput.value = "Current location";
    const known = knownLocation();
    if (known && quiet) {
      state.start = known;
      return state.start;
    }
    if (!navigator.geolocation) {
      if (known) {
        state.start = known;
        return state.start;
      }
      if (!quiet) setRouteError("This browser cannot read location. Open the map in Chrome or Edge and allow location.");
      return null;
    }
    if (!quiet) setStatus("Waiting for location…");
    try {
      const fix = await readPosition();
      rememberLocation(fix);
      state.start = { lat: fix.lat, lon: fix.lon, label: "Current location" };
      if (!quiet) setStatus("Start set to your location.");
      return state.start;
    } catch (error) {
      if (known) {
        state.start = known;
        if (!quiet) setStatus("Using the last location fix.");
        return state.start;
      }
      if (!quiet) setRouteError(locationErrorText(error));
      return null;
    }
  }

  function knownLocation() {
    const fix = state.knownLocation || state.lastFix;
    if (!fix || !Number.isFinite(fix.lat) || !Number.isFinite(fix.lon)) return null;
    return { lat: fix.lat, lon: fix.lon, label: "Current location" };
  }

  function rememberLocation(fix) {
    if (!fix || !Number.isFinite(fix.lat) || !Number.isFinite(fix.lon)) return;
    state.knownLocation = { lat: fix.lat, lon: fix.lon, label: "Current location" };
    try {
      localStorage.setItem("truckers-map-last-location", JSON.stringify(state.knownLocation));
    } catch {
      // Private windows can block storage. The in-memory fix is enough for this visit.
    }
  }

  function readPosition() {
    return new Promise((resolve, reject) => {
      let settled = false;
      let watchId = null;
      const finish = (fn, value) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        if (watchId != null) navigator.geolocation.clearWatch(watchId);
        fn(value);
      };
      const timer = setTimeout(() => finish(reject, { code: 3 }), 20000);
      // Desktop browsers often have no GPS chip. A normal location fix
      // is enough to start, and watching lets the trip continue after
      // the driver allows the permission prompt.
      watchId = navigator.geolocation.watchPosition(
        (position) => {
          finish(resolve, {
            lat: position.coords.latitude,
            lon: position.coords.longitude,
            heading: position.coords.heading,
          });
        },
        (error) => {
          if (error?.code === 1) finish(reject, error);
        },
        { enableHighAccuracy: false, timeout: 20000, maximumAge: 300000 }
      );
    });
  }

  function locationErrorText(error) {
    if (error?.code === 1) {
      return "Location is blocked. Click the lock icon by the address bar, allow location, and Start will continue.";
    }
    return "Still waiting for location. Allow location for this site. Start will continue when the fix arrives.";
  }

  async function resolveEndpoint(text, current) {
    const query = String(text || "").trim();
    if (!query) return null;
    if (/^current location$/i.test(query)) {
      return current || useCurrentLocationAsStart();
    }
    if (current && current.label && current.label === query) return current;
    const results = await searchPlaces(query, boundsToBbox(map.getBounds()));
    const best = pickBestPlace(query, results);
    if (!best) throw new Error(`No match for “${query}”. Try a city and state.`);
    return { lat: best.lat, lon: best.lon, label: best.label };
  }

  function addStopField(value = "") {
    if (!stopFields || stopFields.children.length >= 5) return;
    const row = document.createElement("label");
    row.className = "route-stop-row";
    row.innerHTML = `Stop <span class="route-input-row"><input type="text" placeholder="City, address, or a stop" autocomplete="off"><button type="button">Remove</button></span>`;
    const input = row.querySelector("input");
    input.value = value;
    input.addEventListener("keydown", (event) => {
      if (event.key === "Enter") {
        event.preventDefault();
        startTrip();
      }
    });
    row.querySelector("button").addEventListener("click", () => row.remove());
    stopFields.appendChild(row);
    input.focus();
  }

  async function readStops() {
    const stops = [];
    for (const input of stopFields?.querySelectorAll("input") || []) {
      const stop = await resolveEndpoint(input.value, null);
      if (!stop) throw new Error("Fill in each stop, or remove the empty one.");
      input.value = stop.label || input.value;
      stops.push(stop);
    }
    return stops;
  }

  async function planFromInputs() {
    hideDetails();
    setRouteError("");
    state.planning = true;
    planButton.disabled = true;
    setStatus("Getting directions…");
    try {
      const start = await useCurrentLocationAsStart();
      const stops = await readStops();
      const end = await resolveEndpoint(destInput.value, state.end);
      if (!start) throw new Error(routeError.textContent || "Still waiting for location. Allow location for this site.");
      if (!end) throw new Error("Set a destination: a city, an address, or a stop.");
      state.start = start;
      state.end = end;
      state.stops = stops;
      startInput.value = "Current location";
      destInput.value = end.label || destInput.value;
      await loadRoute(start, end, stops);
      return true;
    } catch (error) {
      setRouteError(error.message || "Could not get directions.");
      setStatus(error.message || "Could not get directions.");
      return false;
    } finally {
      state.planning = false;
      planButton.disabled = false;
    }
  }

  let waitingForLocationStart = false;

  async function startTrip() {
    waitingForLocationStart = true;
    const planned = await planFromInputs();
    if (planned && state.route) {
      waitingForLocationStart = false;
      await startNavigation(false);
      return;
    }
    if (!knownLocation()) watchForLocationPermission();
    else waitingForLocationStart = false;
  }

  function watchForLocationPermission() {
    if (!navigator.permissions?.query) return;
    navigator.permissions
      .query({ name: "geolocation" })
      .then((status) => {
        status.onchange = () => {
          if (status.state === "granted" && waitingForLocationStart && !state.planning) {
            startTrip();
          }
        };
      })
      .catch(() => {});
  }

  async function loadRoute(start, end, stops = []) {
    const token = ++state.planToken;
    const route = await fetchRoute(start, end, { truckProfile: state.truck, stops });
    if (token !== state.planToken) return;
    state.route = route;
    state.constructionZones = [];
    state.slowHits = 0;
    paintRouteTraffic();
    routeLayer.show(route);
    routeLayer.fit();
    paintRoute(route);
    rememberRecent(end);
    onRouteChange?.(route);
    setStatus(`${formatDistance(route.distanceMeters)} · ${formatDuration(route.durationSeconds)}`);
    loadRouteConstruction(route)
      .then((zones) => {
        if (token !== state.planToken) return;
        state.constructionZones = zones;
        routeLayer.showConstruction?.(zones);
        paintRouteTraffic();
      })
      .catch(() => {
        if (token !== state.planToken) return;
        state.constructionZones = [];
        state.slowHits = 0;
        paintRouteTraffic();
      });
    if (routeWarnings) {
      routeWarnings.hidden = false;
      routeWarnings.textContent = "Checking low bridges and weight limits on this route…";
    }
    checkRouteRestrictions(route, state.truck)
      .then((warnings) => {
        if (token !== state.planToken) return;
        state.routeWarnings = warnings;
        paintRouteWarnings(warnings);
      })
      .catch((error) => {
        if (token !== state.planToken) return;
        state.routeWarnings = [];
        if (routeWarnings) {
          routeWarnings.hidden = false;
          routeWarnings.textContent = error.message || "Could not check bridges and weight limits on this route.";
        }
      });
  }

  function paintRoute(route) {
    summary.hidden = false;
    summary.querySelector("#route-miles").textContent = formatDistance(route.distanceMeters);
    summary.querySelector("#route-time").textContent = formatDuration(route.durationSeconds);
    disclaimer.textContent = route.disclaimer || ROUTE_DISCLAIMER;
    routeProfile.textContent = formatProfileSummary(state.truck);
    paintRouteWarnings(state.routeWarnings);
    startNavButton.hidden = false;
    clearButton.hidden = false;
    stepsToggle.hidden = false;
    stepsList.replaceChildren();
    for (const step of route.steps) {
      const item = document.createElement("li");
      const icon = document.createElement("span");
      icon.className = "step-icon";
      icon.setAttribute("aria-hidden", "true");
      icon.textContent = ICONS[step.icon] || "↑";
      const text = document.createElement("span");
      text.className = "step-text";
      text.textContent = step.instruction;
      const dist = document.createElement("span");
      dist.className = "step-dist";
      dist.textContent = step.maneuverType === "arrive" ? "" : formatDistance(step.distanceMeters);
      item.append(icon, text, dist);
      stepsList.appendChild(item);
    }
  }

  function clearRoute() {
    stopNavigation({ keepRoute: false });
    state.route = null;
    state.start = null;
    state.end = null;
    startInput.value = "Current location";
    routeLayer.clear();
    state.constructionZones = [];
    state.slowHits = 0;
    paintRouteTraffic();
    onRouteChange?.(null);
    summary.hidden = true;
    startNavButton.hidden = true;
    clearButton.hidden = true;
    stopFields?.replaceChildren();
    stepsToggle.hidden = true;
    stepsList.hidden = true;
    stepsList.replaceChildren();
    destInput.value = "";
    setRouteError("");
    setStatus("Route cleared.");
  }

  async function navigateToPlace(place) {
    hideDetails();
    openPlanner();
    const title = place.label || place.tags?.name || place.tags?.brand || place.tags?.operator || "Selected place";
    state.end = { lat: place.lat, lon: place.lon, label: title };
    destInput.value = title;
    stopFields?.replaceChildren();
    await startTrip();
  }

  async function startNavigation(simulate) {
    if (!state.route) return;
    hideDetails();
    closePlannerForNav();
    state.navigating = true;
    state.simulating = simulate;
    state.follow = true;
    state.camera = "close";
    state.view3d = Boolean(map.supports3d);
    state.offRouteHits = 0;
    state.spoken = new Set();
    state.spokenTraffic = new Set();
    state.slowHits = 0;
    state.simProgress = 0;
    state.headingFix = null;
    state.travelHeading = null;
    document.body.classList.add("nav-mode");
    map.setDrivingView?.(true);
    map.setGestureLock?.(false);
    banner.hidden = false;
    navBar.hidden = false;
    onRouteChange?.(state.route);
    topbar.hidden = true;
    closeNavSheets();
    bottombar.hidden = true;
    paintCamera();
    enterCloseView();
    paintKnownFix();
    speak(simulate ? "Starting simulated navigation." : "Starting navigation.");
    keepScreenAwake(true);

    if (simulate) {
      tickSimulation();
      state.simTimer = setInterval(tickSimulation, SIMULATE_TICK_MS);
      return;
    }

    if (!navigator.geolocation) {
      setStatus("Turn on location to start.");
      speak("Turn on location to start.");
      return;
    }
    state.watchId = navigator.geolocation.watchPosition(
      (position) => {
        onFix({
          lat: position.coords.latitude,
          lon: position.coords.longitude,
          heading: position.coords.heading,
          speedMps: position.coords.speed,
          accuracy: position.coords.accuracy,
          time: position.timestamp || Date.now(),
        });
      },
      () => {
        if (!state.lastFix) navInstruction.textContent = "Waiting for GPS.";
      },
      { enableHighAccuracy: true, maximumAge: 1000, timeout: 15000 }
    );
  }

  function paintKnownFix() {
    const known = state.lastFix || knownLocation() || state.start;
    const start = state.route?.coordinates?.[0];
    const at = known && Number.isFinite(known.lat) && Number.isFinite(known.lon)
      ? known
      : start;
    if (!at || !Number.isFinite(at.lat) || !Number.isFinite(at.lon)) return;
    onFix({
      lat: at.lat,
      lon: at.lon,
      heading: Number.isFinite(at.heading) ? at.heading : undefined,
      speedMps: 0,
      accuracy: at.accuracy,
      time: Date.now(),
    });
  }

  function closePlannerForNav() {
    panel.hidden = true;
    document.body.classList.remove("route-open");
    directionsButton.setAttribute("aria-expanded", "false");
  }

  function tickSimulation() {
    if (!state.route) return;
    const length = routeLengthMeters(state.route.coordinates) || state.route.distanceMeters;
    const duration = Math.max(1, state.route.durationSeconds);
    const metersPerSecond = (length / duration) * SIMULATE_SPEEDUP;
    state.simProgress += metersPerSecond * (SIMULATE_TICK_MS / 1000);
    const point = pointAtDistance(state.route.coordinates, state.simProgress);
    if (!point) return;
    onFix({
      ...point,
      // Show the route's normal driving speed, not the sped-up demo.
      speedMps: routeCruiseMps(state.route),
      time: Date.now(),
    });
    if (state.simProgress >= length) {
      speak("You have arrived.");
      stopSimulationClock();
    }
  }

  function stopSimulationClock() {
    if (state.simTimer) {
      clearInterval(state.simTimer);
      state.simTimer = null;
    }
  }

  let lastNavPaint = 0;

  function onFix(fix) {
    if (!state.navigating || !state.route) return;
    state.lastFix = fix;
    if (onNavFix && Date.now() - lastNavPaint > 1500) {
      lastNavPaint = Date.now();
      onNavFix();
    }
    const progress = progressAlongRoute(fix, state.route, { offRouteMeters: OFF_ROUTE_METERS });
    // Prefer GPS heading, then movement, then the route bearing.
    // nextTravelHeading freezes the cab when the truck is stopped.
    const travel = nextTravelHeading(state.headingFix, {
      lat: fix.lat,
      lon: fix.lon,
      heading: Number.isFinite(fix.heading) ? fix.heading : progress.heading,
      speedMps: Number.isFinite(fix.speedMps) ? fix.speedMps : undefined,
      time: fix.time || Date.now(),
    });
    state.travelHeading = travel.heading;
    state.headingFix = {
      lat: fix.lat,
      lon: fix.lon,
      heading: travel.heading,
      time: fix.time || Date.now(),
    };
    const arrowHeading = travel.heading;
    const drawAt = progress.snapped && !progress.offRoute ? progress.snapped : fix;
    const pov = state.camera === "close" && map.supports3d && state.view3d;
    routeLayer.setDriver(drawAt.lat, drawAt.lon, arrowHeading, { pov });
    routeLayer.setProgress?.(progress.offRoute ? 0 : progress.progressMeters);
    routeLayer.setAccuracy?.(fix.lat, fix.lon, state.simulating ? 0 : fix.accuracy);
    if (state.camera === "close") {
      // If the driver already zoomed out, leave the wider view alone
      // until they tap Recenter. Also pause follow while a finger or
      // wheel is on the map, otherwise the 3D camera would snap back
      // before zoomend can notice the zoom-out.
      if (map.hadUserGesture && map.hadUserGesture() && map.engine === "maplibre") {
        // Wait for dragstart / zoomend to decide.
      } else if (!map.supports3d && cameraModeForZoom(map.getZoom(), NAV_FOLLOW_ZOOM) !== "close") {
        enterFreeView();
      } else if (map.setPov) {
        map.setPov(drawAt.lat, drawAt.lon, arrowHeading, {
          animate: false,
          flat: !state.view3d || !map.supports3d,
        });
      } else {
        map.setView([drawAt.lat, drawAt.lon], NAV_FOLLOW_ZOOM, { animate: false });
      }
    }
    state.lastProgressMeters = progress.progressMeters;
    const moving = Number(fix.speedMps) > 2.2 || state.simulating;
    map.setGestureLock?.(moving && state.camera === "close");
    document.body.classList.toggle("is-moving", moving);
    paintBanner(progress, fix);
    maybeSpeak(progress);
    if (!state.simulating) maybeReroute(fix, progress);
  }

  function paintBanner(progress, fix) {
    const upcoming = progress.nextStep && progress.currentStep?.maneuverType !== "arrive"
      ? progress.nextStep
      : progress.currentStep;
    const showStep = progress.currentStep?.maneuverType === "depart" && progress.distanceToManeuver > 30
      ? progress.nextStep || progress.currentStep
      : upcoming;
    navIcon.innerHTML = maneuverSvg(showStep?.icon || "straight");
    navDistance.textContent = progress.arrived ? "Arrived" : formatDistance(progress.distanceToManeuver);
    banner.classList.toggle("is-arrived", Boolean(progress.arrived));
    const showIndex = state.route.steps.indexOf(showStep);
    let thenIndex = showIndex + 1;
    while (
      thenIndex < state.route.steps.length &&
      formatManeuver(state.route.steps[thenIndex]) === formatManeuver(showStep || {})
    ) {
      thenIndex += 1;
    }
    const thenStep = state.route.steps[thenIndex] || null;
    const road =
      streetLabel(showStep) ||
      streetLabel(thenStep) ||
      streetLabel(progress.currentStep) ||
      "On route";
    navStreet.textContent = road;
    navInstruction.textContent = progress.arrived
      ? state.end?.label || "You have arrived."
      : progress.offRoute
        ? "Off route — recalculating if you stay off the line."
        : formatManeuver(showStep || {});
    const showNext = Boolean(thenStep && !progress.arrived && thenStep.maneuverType !== "arrive");
    navThen.hidden = true;
    navThen.textContent = "";
    if (navNext) navNext.hidden = !showNext;
    if (showNext && navNextIcon && navNextDistance) {
      navNextIcon.innerHTML = maneuverSvg(thenStep.icon || "straight");
      navNextDistance.textContent = formatDistance(thenStep.distanceMeters || 0);
    }
    navRemaining.textContent = `${formatDistance(progress.remainingMeters)} left`;
    const delay = currentDelaySeconds(progress, fix);
    navEta.textContent = delay >= 45
      ? `ETA ${formatEtaClock(progress.remainingSeconds + delay)} · +${Math.max(1, Math.round(delay / 60))} min`
      : `ETA ${formatEtaClock(progress.remainingSeconds)}`;
    const ratio = routeProgressRatio(progress.remainingMeters, state.route.distanceMeters);
    navProgressBar.style.width = `${Math.round(ratio * 100)}%`;
    let speedMps = Number(fix?.speedMps);
    if (!Number.isFinite(speedMps) || speedMps < 0) {
      speedMps = speedFromFixes(state.lastSpeedFix, {
        lat: fix.lat,
        lon: fix.lon,
        time: fix.time || Date.now(),
      });
    }
    const mph = Number(formatSpeedMph(speedMps));
    navSpeedValue.textContent = String(mph);
    navSpeed.classList.toggle("is-over", Boolean(state.speedLimit && mph > state.speedLimit.mph + 2));
    state.lastSpeedFix = { lat: fix.lat, lon: fix.lon, time: fix.time || Date.now() };
    paintLimit();
    maybeLookupLimit(fix, streetLabel(progress.currentStep) || road);
    paintNavAlert();
  }

  function paintLimit() {
    if (!state.speedLimit) {
      navLimit.hidden = true;
      return;
    }
    navLimit.hidden = false;
    navLimitValue.textContent = String(state.speedLimit.mph);
  }

  function maybeLookupLimit(fix, roadName) {
    const movedFar =
      !state.lastLimitPoint ||
      Math.abs(state.lastLimitPoint.lat - fix.lat) > 0.0012 ||
      Math.abs(state.lastLimitPoint.lon - fix.lon) > 0.0012;
    if (!movedFar && Date.now() - state.lastLimitAt < 12000) return;
    state.lastLimitAt = Date.now();
    state.lastLimitPoint = { lat: fix.lat, lon: fix.lon };
    state.limitController?.abort();
    const controller = new AbortController();
    state.limitController = controller;
    lookupSpeedLimit(fix.lat, fix.lon, roadName, { signal: controller.signal })
      .then((limit) => {
        if (!state.navigating) return;
        // Keep the last posted limit if this lookup found no tag.
        // A blank sign every few seconds is worse than a slightly
        // stale limit on the same highway.
        if (limit) state.speedLimit = limit;
        paintLimit();
      })
      .catch(() => {});
  }

  function currentDelaySeconds(progress, fix) {
    const ahead = (state.constructionZones || []).filter(
      (zone) => zone.progressMeters >= (progress?.progressMeters || 0) - 40
    );
    const cruise = routeCruiseMps(state.route);
    let speedMps = Number(fix?.speedMps);
    if (!Number.isFinite(speedMps) || speedMps < 0) speedMps = cruise;
    if (isSlowTraffic(speedMps, cruise)) state.slowHits += 1;
    else state.slowHits = Math.max(0, state.slowHits - 1);
    return (
      constructionDelaySeconds(ahead, cruise) +
      trafficDelaySeconds(progress.remainingMeters, progress.remainingSeconds, speedMps, state.slowHits)
    );
  }

  function paintNavAlert() {
    const progressMeters = state.lastProgressMeters || 0;
    const zone = nextZoneAhead(state.constructionZones, progressMeters);
    if (zone) {
      const aheadMeters = Math.max(0, zone.progressMeters - progressMeters);
      navAlert.hidden = false;
      const label = zone.name && zone.name !== "Construction" ? ` · ${zone.name}` : "";
      navAlert.textContent = `Construction ahead${label} · ${formatDistance(aheadMeters)}`;
      const key = `construction:${zone.id}`;
      if (aheadMeters < 1600 && !state.spokenTraffic.has(key)) {
        state.spokenTraffic.add(key);
        speak(`Construction ahead in ${formatDistance(aheadMeters)}.`);
      }
      return;
    }
    if (state.slowHits >= 4) {
      navAlert.hidden = false;
      navAlert.textContent = "Slow traffic ahead · ETA includes the delay";
      return;
    }
    const warning = state.routeWarnings[0];
    navAlert.hidden = !warning;
    navAlert.textContent = warning
      ? `${warning.name}: ${warning.reasons.join(" · ")}`
      : "";
  }

  function paintRouteTraffic() {
    if (!routeTraffic) return;
    const zones = state.constructionZones || [];
    if (!zones.length) {
      routeTraffic.hidden = true;
      routeTraffic.textContent = "";
      return;
    }
    const delay = constructionDelaySeconds(zones, routeCruiseMps(state.route));
    const time = summary.querySelector("#route-time");
    if (time && state.route) {
      time.textContent = `${formatDuration((state.route.durationSeconds || 0) + delay)} with delays`;
    }
    routeTraffic.hidden = false;
    routeTraffic.textContent = `${zones.length} construction ${zones.length === 1 ? "zone" : "zones"} on this route · +${Math.max(1, Math.round(delay / 60))} min`;
  }

  function paintRouteWarnings(warnings) {
    if (!routeWarnings) return;
    if (!warnings?.length) {
      routeWarnings.hidden = true;
      routeWarnings.textContent = "";
      return;
    }
    routeWarnings.hidden = false;
    routeWarnings.textContent = warnings
      .map((item) => `${item.name}: ${item.reasons.join(", ")}`)
      .join(" · ");
    routeWarnings.scrollIntoView({ block: "nearest" });
  }

  function readTruckForm() {
    return {
      heightFt: document.querySelector("#truck-height-ft").value,
      heightIn: document.querySelector("#truck-height-in").value,
      widthFt: document.querySelector("#truck-width").value,
      lengthFt: document.querySelector("#truck-length").value,
      weightLb: document.querySelector("#truck-weight").value,
      axles: document.querySelector("#truck-axles").value,
      hazmat: document.querySelector("#truck-hazmat").checked,
    };
  }

  function paintTruckForm() {
    const truck = state.truck;
    document.querySelector("#truck-height-ft").value = truck.heightFt;
    document.querySelector("#truck-height-in").value = truck.heightIn;
    document.querySelector("#truck-width").value = truck.widthFt;
    document.querySelector("#truck-length").value = truck.lengthFt;
    document.querySelector("#truck-weight").value = truck.weightLb;
    document.querySelector("#truck-axles").value = truck.axles;
    document.querySelector("#truck-hazmat").checked = truck.hazmat;
    truckSummary.textContent = formatProfileSummary(truck);
  }

  function maybeSpeak(progress) {
    if (!state.voice) return;
    const step = progress.nextStep || progress.currentStep;
    if (!step) return;
    const keyBase = `${progress.stepIndex}`;
    const meters = progress.distanceToManeuver;
    let bucket = "";
    if (progress.arrived) bucket = "arrive";
    else if (meters <= 80) bucket = "now";
    else if (meters <= 400) bucket = "near";
    else if (meters <= 900) bucket = "soon";
    if (!bucket) return;
    const key = `${keyBase}:${bucket}`;
    if (state.spoken.has(key)) return;
    state.spoken.add(key);
    speak(progress.arrived ? "You have arrived." : voicePrompt(step, meters));
  }

  function speak(text) {
    if (!state.voice || !window.speechSynthesis || !text) return;
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.rate = 1;
    window.speechSynthesis.speak(utterance);
  }

  async function maybeReroute(fix, progress) {
    if (!progress.offRoute) {
      state.offRouteHits = 0;
      return;
    }
    state.offRouteHits += 1;
    if (state.offRouteHits < OFF_ROUTE_HITS) return;
    if (Date.now() - state.lastRerouteAt < REROUTE_COOLDOWN_MS) return;
    if (!state.end) return;
    state.lastRerouteAt = Date.now();
    navInstruction.textContent = "Recalculating…";
    speak("Recalculating.");
    await rerouteFromFix(fix, progress.heading);
  }

  async function rerouteFromFix(fix, heading) {
    if (!fix || !state.end) return;
    try {
      const start = { lat: fix.lat, lon: fix.lon, label: "Current location" };
      const route = await fetchRoute(start, state.end, { truckProfile: state.truck });
      if (!state.navigating) return;
      state.route = route;
      state.start = start;
      state.spoken = new Set();
      state.offRouteHits = 0;
      routeLayer.show(route);
      routeLayer.setDriver(fix.lat, fix.lon, heading ?? state.travelHeading ?? 0);
      paintRoute(route);
      onRouteChange?.(route);
    } catch {
      navInstruction.textContent = "Could not recalculate. Stay with the last route.";
    }
  }

  function stopNavigation({ keepRoute = true } = {}) {
    stopSimulationClock();
    if (state.watchId != null && navigator.geolocation) {
      navigator.geolocation.clearWatch(state.watchId);
    }
    state.watchId = null;
    state.navigating = false;
    state.simulating = false;
    document.body.classList.remove("nav-mode");
    map.setDrivingView?.(false);
    map.setGestureLock?.(false);
    banner.hidden = true;
    navBar.hidden = true;
    topbar.hidden = false;
    state.speedLimit = null;
    state.limitController?.abort();
    closeNavSheets();
    bottombar.hidden = false;
    routeLayer.hideDriver();
    map.stopFollow?.();
    state.headingFix = null;
    state.travelHeading = null;
    if (map.setView && state.lastFix) {
      map.setView([state.lastFix.lat, state.lastFix.lon], Math.max(map.getZoom(), 13), {
        animate: true,
        pitch: 0,
        bearing: 0,
      });
    }
    if (window.speechSynthesis) window.speechSynthesis.cancel();
    keepScreenAwake(false);
    if (keepRoute && state.route) routeLayer.fit();
    closePlanner();
    onRouteChange?.(null);
  }

  let wakeLock = null;

  async function keepScreenAwake(on) {
    try {
      if (!on) {
        await wakeLock?.release();
        wakeLock = null;
        return;
      }
      if (!navigator.wakeLock?.request) return;
      wakeLock = await navigator.wakeLock.request("screen");
    } catch {
      wakeLock = null;
    }
  }

  function isNavigating() {
    return state.navigating;
  }

  function plannerIsOpen() {
    return !panel.hidden;
  }

  let destSuggestTimer = 0;
  let destSuggestToken = 0;
  let destSuggestions = [];

  function wireDestinationSuggest(input) {
    input.addEventListener("input", () => {
      const query = input.value.trim();
      if (query.length < 2) {
        hideDestSuggest();
        return;
      }
      const preview = refineSuggestions(destSuggestions, query);
      if (preview.length) paintDestSuggest(preview, query);
      clearTimeout(destSuggestTimer);
      destSuggestTimer = setTimeout(() => refreshDestSuggest(query), 220);
    });
    input.addEventListener("keydown", (event) => {
      if (event.key === "Escape") hideDestSuggest();
    });
  }

  async function refreshDestSuggest(query) {
    const token = ++destSuggestToken;
    try {
      const bounds = map.getBounds?.();
      const remote = await suggestPlaces(query, {
        bbox: boundsToBbox(map.getBounds()),
        lat: bounds ? (bounds.getSouth() + bounds.getNorth()) / 2 : undefined,
        lon: bounds ? (bounds.getWest() + bounds.getEast()) / 2 : undefined,
      });
      if (token !== destSuggestToken || destInput.value.trim() !== query) return;
      destSuggestions = rankSuggestions(query, remote);
      paintDestSuggest(destSuggestions, query);
    } catch {
      // Keep whatever local preview is already on screen.
    }
  }

  function paintDestSuggest(results, query) {
    if (!destSuggest) return;
    destSuggest.replaceChildren();
    destSuggestions = results;
    for (const result of results.slice(0, 6)) {
      const item = document.createElement("li");
      const button = document.createElement("button");
      button.type = "button";
      button.innerHTML = `<strong></strong><span></span>`;
      button.querySelector("strong").textContent = result.title || result.label;
      button.querySelector("span").textContent = result.subtitle || result.label;
      button.addEventListener("click", () => {
        const label = [result.title, result.subtitle].filter(Boolean).join(", ") || result.label;
        destInput.value = label;
        state.end = { lat: result.lat, lon: result.lon, label };
        hideDestSuggest();
      });
      item.appendChild(button);
      destSuggest.appendChild(item);
    }
    destSuggest.hidden = results.length === 0;
    destInput.setAttribute("aria-expanded", String(results.length > 0));
    void query;
  }

  function hideDestSuggest() {
    if (!destSuggest) return;
    destSuggest.hidden = true;
    destSuggest.replaceChildren();
    destInput.setAttribute("aria-expanded", "false");
  }

  function currentRoute() {
    return state.route;
  }

  function loadSavedLocation() {
    try {
      const saved = JSON.parse(localStorage.getItem("truckers-map-last-location"));
      if (saved && Number.isFinite(saved.lat) && Number.isFinite(saved.lon)) {
        return { lat: saved.lat, lon: saved.lon, label: "Current location" };
      }
    } catch {
      return null;
    }
    return null;
  }

  function loadRecents() {
    try {
      const saved = JSON.parse(localStorage.getItem("truckers-map-recents"));
      return Array.isArray(saved) ? saved.filter((item) => item?.label && Number.isFinite(item.lat)) : [];
    } catch {
      return [];
    }
  }

  function rememberRecent(end) {
    if (!end?.label || !Number.isFinite(end.lat)) return;
    const next = [end, ...loadRecents().filter((item) => item.label !== end.label)].slice(0, 5);
    localStorage.setItem("truckers-map-recents", JSON.stringify(next));
    paintRecents();
  }

  function paintRecents() {
    const recents = loadRecents();
    recentsBox.hidden = recents.length === 0;
    recentsList.replaceChildren();
    for (const recent of recents) {
      const button = document.createElement("button");
      button.type = "button";
      button.textContent = recent.label;
      button.addEventListener("click", () => {
        state.end = recent;
        destInput.value = recent.label;
        startTrip();
      });
      recentsList.appendChild(button);
    }
  }

  return {
    navigateToPlace,
    isNavigating,
    plannerIsOpen,
    closePlanner,
    openPlanner,
    currentRoute,
    rememberLocation,
    driverFix() {
      return state.lastFix || state.knownLocation || null;
    },
  };
}

function maneuverSvg(icon) {
  const paths = {
    left: "M20 11h-9.2L14 7.8 12.6 6.4 5.2 13.8 12.6 21.2 14 19.8 10.8 16.6H20z",
    right: "M4 11h9.2L10 7.8 11.4 6.4 18.8 13.8 11.4 21.2 10 19.8 13.2 16.6H4z",
    "slight-left": "M12 21V11.2L8.6 14.6 7.2 13.2 13 7.4l1.4 1.4L12.2 11H16v2h-4v8z",
    "slight-right": "M12 21V11.2l3.4 3.4 1.4-1.4L11 7.4 9.6 8.8 11.8 11H8v2h4v8z",
    "fork-left": "M11 21v-8.5L6.2 7.7 7.6 6.3 12 10.7V3h2v8.2l3.2-3.2 1.4 1.4L13 15.2V21z",
    "fork-right": "M13 21v-8.5l4.8-4.8-1.4-1.4L12 10.7V3h-2v8.2L6.8 8.1 5.4 9.5 11 15.2V21z",
    straight: "M11 20V9.8L8.4 12.4 7 11l5-5 5 5-1.4 1.4L13 9.8V20z",
    depart: "M11 20V9.8L8.4 12.4 7 11l5-5 5 5-1.4 1.4L13 9.8V20z",
    arrive: "M12 3a7 7 0 0 0-7 7c0 5.2 7 11 7 11s7-5.8 7-11a7 7 0 0 0-7-7zm0 9.5A2.5 2.5 0 1 1 12 7a2.5 2.5 0 0 1 0 5.5z",
    uturn: "M8 19V11a4 4 0 0 1 8 0v2h-2v-2a2 2 0 0 0-4 0v8H8zm8-1-3 3-1.4-1.4L13.2 18H16z",
    ramp: "M7 19V9h6l-2-2 1.4-1.4L17.8 11l-5.4 5.4L11 15l2-2H9v6z",
    merge: "M7 19V9h6l-2-2 1.4-1.4L17.8 11l-5.4 5.4L11 15l2-2H9v6z",
    "fork-left": "M16 5 8 13v-3H6v8h8v-2h-3l8-8z",
    "fork-right": "M8 5l8 8v-3h2v8H10v-2h3L5 8z",
    roundabout: "M12 5a7 7 0 1 0 6.3 10H16a5 5 0 1 1 1-3h-3l3 3 3-3h-2.1A7 7 0 0 0 12 5z",
  };
  const d = paths[icon] || paths.straight;
  return `<svg viewBox="0 0 24 24" width="42" height="42" aria-hidden="true"><path fill="currentColor" d="${d}"></path></svg>`;
}
