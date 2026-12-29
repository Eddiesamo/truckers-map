// Pure navigation math: distances, turn text, step progress, and
// off-route checks. No map, no GPS, no network — so the tests can
// run this file with Node alone.
//
// Live GPS, the simulator, and the banner live in nav-ui.js.
// Fetching a route lives in routing.js.

export const METERS_PER_MILE = 1609.344;
export const FEET_PER_METER = 3.280839895;

export function metersToMiles(meters) {
  return Number(meters) / METERS_PER_MILE;
}

export function metersToFeet(meters) {
  return Number(meters) * FEET_PER_METER;
}

// Truck-cab distances: feet up close, then miles.
export function formatDistance(meters) {
  const value = Number(meters);
  if (!Number.isFinite(value) || value < 0) return "—";
  const miles = metersToMiles(value);
  if (miles < 0.1) {
    const feet = metersToFeet(value);
    const rounded = feet < 100 ? Math.round(feet / 10) * 10 : Math.round(feet / 50) * 50;
    return `${Math.max(0, rounded)} ft`;
  }
  if (miles < 10) return `${miles.toFixed(1)} mi`;
  return `${Math.round(miles)} mi`;
}

export function formatDuration(seconds) {
  const total = Math.max(0, Math.round(Number(seconds) || 0));
  const hours = Math.floor(total / 3600);
  const minutes = Math.round((total % 3600) / 60);
  if (hours <= 0) return `${Math.max(1, minutes)} min`;
  if (minutes === 60) return `${hours + 1} hr`;
  if (minutes === 0) return `${hours} hr`;
  return `${hours} hr ${minutes} min`;
}

export function formatEtaClock(remainingSeconds, now = Date.now()) {
  const arrival = new Date(now + Math.max(0, Number(remainingSeconds) || 0) * 1000);
  return arrival.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
}

export function streetLabel(step) {
  const name = String(step?.street || step?.name || "").trim();
  const ref = String(step?.ref || "").trim();
  if (name && ref && !name.includes(ref)) return `${name} (${ref})`;
  return name || ref || "";
}

function modifierWord(modifier) {
  switch (modifier) {
    case "left":
      return "left";
    case "right":
      return "right";
    case "slight left":
      return "slight left";
    case "slight right":
      return "slight right";
    case "sharp left":
      return "sharp left";
    case "sharp right":
      return "sharp right";
    case "straight":
      return "straight";
    case "uturn":
      return "U-turn";
    default:
      return "";
  }
}

// Short banner / list text for one OSRM-style maneuver.
export function formatManeuver(step) {
  const type = step?.maneuverType || step?.maneuver?.type || "";
  const modifier = step?.modifier || step?.maneuver?.modifier || "";
  const street = streetLabel(step);
  const onto = street ? ` onto ${street}` : "";
  const on = street ? ` on ${street}` : "";

  if (type === "depart") {
    const way = modifierWord(modifier);
    if (way && way !== "straight") return `Head ${way}${on}`;
    return street ? `Head out${on}` : "Head out";
  }
  if (type === "arrive") return "Arrive at destination";
  if (type === "roundabout" || type === "rotary") {
    return street ? `Enter the roundabout, then exit${onto}` : "Enter the roundabout";
  }
  if (type === "exit roundabout" || type === "exit rotary") {
    return street ? `Exit the roundabout${onto}` : "Exit the roundabout";
  }
  if (modifier === "uturn" || type === "continue" && modifier === "uturn") {
    return street ? `Make a U-turn${onto}` : "Make a U-turn";
  }
  if (type === "on ramp") {
    const way = modifierWord(modifier);
    return way ? `Take the ramp ${way}${onto}` : `Take the ramp${onto}`;
  }
  if (type === "off ramp") {
    const way = modifierWord(modifier);
    return way ? `Take the exit ${way}${onto}` : `Take the exit${onto}`;
  }
  if (type === "merge") {
    const way = modifierWord(modifier);
    return way ? `Merge ${way}${onto}` : `Merge${onto}`;
  }
  if (type === "fork") {
    const way = modifierWord(modifier);
    return way ? `Keep ${way} at the fork${onto}` : `Keep going at the fork${onto}`;
  }
  if (type === "end of road") {
    const way = modifierWord(modifier);
    return way ? `Turn ${way} at the end of the road${onto}` : `Turn at the end of the road${onto}`;
  }
  if (type === "new name" || type === "continue" || type === "notification") {
    if (modifier === "straight" || !modifier) {
      return street ? `Continue${onto}` : "Continue straight";
    }
  }
  const way = modifierWord(modifier);
  if (way === "straight") return street ? `Continue${onto}` : "Continue straight";
  if (way === "U-turn") return street ? `Make a U-turn${onto}` : "Make a U-turn";
  if (way) return `Turn ${way}${onto}`;
  return street ? `Continue${onto}` : "Continue";
}

export function maneuverIcon(step) {
  const type = step?.maneuverType || step?.maneuver?.type || "";
  const modifier = step?.modifier || step?.maneuver?.modifier || "";
  if (type === "arrive") return "arrive";
  if (type === "depart") return "depart";
  if (type === "roundabout" || type === "rotary" || type === "exit roundabout") return "roundabout";
  if (modifier === "uturn") return "uturn";
  if (type === "on ramp" || type === "off ramp") return "ramp";
  if (type === "merge") return "merge";
  if (type === "fork") return modifier.includes("right") ? "fork-right" : "fork-left";
  if (modifier === "left" || modifier === "sharp left") return "left";
  if (modifier === "right" || modifier === "sharp right") return "right";
  if (modifier === "slight left") return "slight-left";
  if (modifier === "slight right") return "slight-right";
  return "straight";
}

export function voicePrompt(step, distanceMeters) {
  const instruction = formatManeuver(step);
  if (step?.maneuverType === "arrive" || step?.maneuver?.type === "arrive") {
    if (distanceMeters <= 80) return "You have arrived.";
    return `Destination ahead. ${formatDistance(distanceMeters)}.`;
  }
  if (distanceMeters <= 80) return instruction;
  return `In ${formatDistance(distanceMeters)}, ${instruction.charAt(0).toLowerCase()}${instruction.slice(1)}`;
}

export function metersBetween(a, b) {
  const earth = 6371000;
  const toRadians = (degrees) => (degrees * Math.PI) / 180;
  const dLat = toRadians(b.lat - a.lat);
  const dLon = toRadians(b.lon - a.lon);
  const lat1 = toRadians(a.lat);
  const lat2 = toRadians(b.lat);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLon / 2) ** 2;
  return 2 * earth * Math.asin(Math.min(1, Math.sqrt(h)));
}

function toLocalMeters(origin, point) {
  const latRad = (origin.lat * Math.PI) / 180;
  return {
    x: (point.lon - origin.lon) * Math.cos(latRad) * 111320,
    y: (point.lat - origin.lat) * 110540,
  };
}

function fromLocalMeters(origin, x, y) {
  const latRad = (origin.lat * Math.PI) / 180;
  return {
    lat: origin.lat + y / 110540,
    lon: origin.lon + x / (Math.cos(latRad) * 111320),
  };
}

export function bearingDegrees(a, b) {
  const lat1 = (a.lat * Math.PI) / 180;
  const lat2 = (b.lat * Math.PI) / 180;
  const dLon = ((b.lon - a.lon) * Math.PI) / 180;
  const y = Math.sin(dLon) * Math.cos(lat2);
  const x =
    Math.cos(lat1) * Math.sin(lat2) -
    Math.sin(lat1) * Math.cos(lat2) * Math.cos(dLon);
  return ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
}

export function normalizeHeading(degrees) {
  const value = Number(degrees);
  if (!Number.isFinite(value)) return 0;
  return ((value % 360) + 360) % 360;
}

// Shortest turn from one heading to another, in degrees.
// Positive is clockwise.
export function headingDelta(from, to) {
  let delta = normalizeHeading(to) - normalizeHeading(from);
  if (delta > 180) delta -= 360;
  if (delta < -180) delta += 360;
  return delta;
}

// About 2.5 mph. Below this, GPS heading jitters and the truck
// should keep pointing the way it was last moving.
export const STOPPED_SPEED_MPS = 1.1;

export function isStopped(speedMps, previousFix, currentFix) {
  if (Number.isFinite(speedMps) && speedMps >= 0) return speedMps < STOPPED_SPEED_MPS;
  if (!previousFix || !currentFix) return false;
  const seconds = (Number(currentFix.time) - Number(previousFix.time)) / 1000;
  if (!(seconds > 0.2)) return false;
  return metersBetween(previousFix, currentFix) / seconds < STOPPED_SPEED_MPS;
}

// Pick a stable travel heading for the truck and the follow camera.
// GPS heading wins while moving. If the phone does not report heading,
// use the direction from the last fix to this one. When stopped, keep
// the last good heading so the cab does not spin in the parking lot.
export function nextTravelHeading(previous, fix, options = {}) {
  const lastHeading = Number.isFinite(previous?.heading) ? previous.heading : null;
  const speedMps = Number.isFinite(fix?.speedMps) ? fix.speedMps : options.speedMps;
  if (isStopped(speedMps, previous, fix) && lastHeading != null) {
    return { heading: lastHeading, frozen: true };
  }

  let raw = null;
  if (Number.isFinite(fix?.heading) && fix.heading >= 0) raw = fix.heading;
  else if (previous && fix && metersBetween(previous, fix) >= 3) raw = bearingDegrees(previous, fix);
  else if (lastHeading != null) raw = lastHeading;
  else raw = 0;

  if (lastHeading == null) return { heading: normalizeHeading(raw), frozen: false };

  const delta = headingDelta(lastHeading, raw);
  // Ignore tiny GPS wobble. Cap each step so a noisy jump cannot
  // snap the camera around.
  if (Math.abs(delta) < 2.5) return { heading: lastHeading, frozen: false };
  const maxStep = options.maxStep ?? 22;
  const eased = delta * (options.smooth ?? 0.55);
  const step = Math.max(-maxStep, Math.min(maxStep, eased));
  return { heading: normalizeHeading(lastHeading + step), frozen: false };
}

// Closest point on the route line, plus how far along the line that
// point sits. Used for step progress, remaining miles, and off-route.
export function nearestOnRoute(position, coordinates) {
  if (!position || !Array.isArray(coordinates) || coordinates.length === 0) {
    return {
      index: 0,
      distanceMeters: Infinity,
      progressMeters: 0,
      point: null,
      heading: 0,
    };
  }
  if (coordinates.length === 1) {
    return {
      index: 0,
      distanceMeters: metersBetween(position, coordinates[0]),
      progressMeters: 0,
      point: coordinates[0],
      heading: 0,
    };
  }

  let best = {
    index: 0,
    distanceMeters: Infinity,
    progressMeters: 0,
    point: coordinates[0],
    heading: 0,
  };
  let walked = 0;

  for (let i = 0; i < coordinates.length - 1; i += 1) {
    const start = coordinates[i];
    const end = coordinates[i + 1];
    const segment = metersBetween(start, end);
    const localEnd = toLocalMeters(start, end);
    const localPos = toLocalMeters(start, position);
    const lengthSq = localEnd.x ** 2 + localEnd.y ** 2;
    let t = 0;
    if (lengthSq > 0) {
      t = (localPos.x * localEnd.x + localPos.y * localEnd.y) / lengthSq;
      t = Math.max(0, Math.min(1, t));
    }
    const snapped = fromLocalMeters(start, localEnd.x * t, localEnd.y * t);
    const distance = metersBetween(position, snapped);
    if (distance < best.distanceMeters) {
      best = {
        index: i,
        distanceMeters: distance,
        progressMeters: walked + segment * t,
        point: snapped,
        heading: bearingDegrees(start, end),
      };
    }
    walked += segment;
  }
  return best;
}

export function routeLengthMeters(coordinates) {
  if (!Array.isArray(coordinates) || coordinates.length < 2) return 0;
  let total = 0;
  for (let i = 0; i < coordinates.length - 1; i += 1) {
    total += metersBetween(coordinates[i], coordinates[i + 1]);
  }
  return total;
}

export function pointAtDistance(coordinates, meters) {
  if (!Array.isArray(coordinates) || coordinates.length === 0) return null;
  if (coordinates.length === 1) {
    return { ...coordinates[0], heading: 0, progressMeters: 0 };
  }
  let left = Math.max(0, Number(meters) || 0);
  for (let i = 0; i < coordinates.length - 1; i += 1) {
    const start = coordinates[i];
    const end = coordinates[i + 1];
    const segment = metersBetween(start, end);
    if (left <= segment || i === coordinates.length - 2) {
      const t = segment > 0 ? Math.min(1, left / segment) : 0;
      return {
        lat: start.lat + (end.lat - start.lat) * t,
        lon: start.lon + (end.lon - start.lon) * t,
        heading: bearingDegrees(start, end),
        progressMeters: Math.min(routeLengthMeters(coordinates), (Number(meters) || 0)),
      };
    }
    left -= segment;
  }
  const last = coordinates[coordinates.length - 1];
  return { ...last, heading: 0, progressMeters: routeLengthMeters(coordinates) };
}

export function isOffRoute(distanceMeters, thresholdMeters) {
  return Number(distanceMeters) > Number(thresholdMeters);
}

// Split the drawn line at the truck so the road already driven can
// fade and the road ahead stays the bright guidance line.
export function splitRouteAtProgress(coordinates, progressMeters) {
  if (!coordinates?.length) return { traveled: [], remaining: [] };
  if (coordinates.length === 1) return { traveled: [coordinates[0]], remaining: [coordinates[0]] };
  const total = routeLengthMeters(coordinates);
  const target = Math.max(0, Math.min(total, Number(progressMeters) || 0));
  const traveled = [coordinates[0]];
  let walked = 0;
  for (let i = 0; i < coordinates.length - 1; i += 1) {
    const start = coordinates[i];
    const end = coordinates[i + 1];
    const segment = metersBetween(start, end);
    if (walked + segment >= target) {
      const t = segment > 0 ? (target - walked) / segment : 0;
      const cut = {
        lat: start.lat + (end.lat - start.lat) * t,
        lon: start.lon + (end.lon - start.lon) * t,
      };
      traveled.push(cut);
      return { traveled, remaining: [cut, ...coordinates.slice(i + 1)] };
    }
    traveled.push(end);
    walked += segment;
  }
  return { traveled: coordinates.slice(), remaining: [coordinates[coordinates.length - 1]] };
}

// A small ring around the GPS fix. Hammer shows this so a driver can
// see how tight the current location is.
export function accuracyRing(lat, lon, meters, steps = 48) {
  const radius = Math.max(4, Number(meters) || 0);
  const latRad = (lat * Math.PI) / 180;
  const dLat = radius / 111320;
  const dLon = radius / (111320 * Math.max(0.2, Math.cos(latRad)));
  const ring = [];
  for (let i = 0; i <= steps; i += 1) {
    const angle = (i / steps) * Math.PI * 2;
    ring.push({
      lat: lat + Math.sin(angle) * dLat,
      lon: lon + Math.cos(angle) * dLon,
    });
  }
  return ring;
}

function stepStarts(route) {
  const starts = [];
  let walked = 0;
  for (const step of route.steps) {
    starts.push(walked);
    walked += Math.max(0, Number(step.distanceMeters) || 0);
  }
  return { starts, total: walked };
}

// Where the driver is along the planned steps.
export function progressAlongRoute(position, route, options = {}) {
  const threshold = options.offRouteMeters ?? 80;
  const nearest = nearestOnRoute(position, route.coordinates);
  const { starts, total } = stepStarts(route);
  const lineLength = routeLengthMeters(route.coordinates) || route.distanceMeters || total;
  const scale = lineLength > 0 && total > 0 ? total / lineLength : 1;
  const alongSteps = Math.min(total, nearest.progressMeters * scale);

  let stepIndex = 0;
  for (let i = 0; i < starts.length; i += 1) {
    if (alongSteps + 1 >= starts[i]) stepIndex = i;
  }
  const current = route.steps[stepIndex] || route.steps[route.steps.length - 1];
  const next = route.steps[stepIndex + 1] || current;
  const stepEnd = starts[stepIndex] + Math.max(0, Number(current?.distanceMeters) || 0);
  const distanceToManeuver = Math.max(0, stepEnd - alongSteps);
  const remainingMeters = Math.max(0, (route.distanceMeters || total) - alongSteps);
  const fractionLeft =
    route.distanceMeters > 0 ? remainingMeters / route.distanceMeters : 0;
  const remainingSeconds = Math.max(0, (route.durationSeconds || 0) * fractionLeft);

  return {
    stepIndex,
    currentStep: current,
    nextStep: next,
    distanceToManeuver,
    remainingMeters,
    remainingSeconds,
    progressMeters: nearest.progressMeters,
    offRoute: isOffRoute(nearest.distanceMeters, threshold),
    distanceFromRoute: nearest.distanceMeters,
    snapped: nearest.point,
    heading: nearest.heading,
    arrived: remainingMeters <= 40 || current?.maneuverType === "arrive" && distanceToManeuver <= 40,
  };
}

// Camera mode after the driver zooms during navigation.
// Any zoom-out from the close follow level leaves follow so the
// driver can look around, then tap Recenter.
export function cameraModeForZoom(zoom, followZoom = 16) {
  return Number(zoom) + 0.01 >= Number(followZoom) ? "close" : "free";
}

export const METERS_PER_SECOND_TO_MPH = 2.2369362921;

export function metersPerSecondToMph(metersPerSecond) {
  const value = Number(metersPerSecond);
  if (!Number.isFinite(value) || value < 0) return 0;
  return value * METERS_PER_SECOND_TO_MPH;
}

export function formatSpeedMph(metersPerSecond) {
  return String(Math.max(0, Math.round(metersPerSecondToMph(metersPerSecond))));
}

// Speed from two GPS points when the phone does not report speed.
export function speedFromFixes(previous, current) {
  if (!previous || !current) return 0;
  const seconds = (Number(current.time) - Number(previous.time)) / 1000;
  if (!(seconds > 0.2)) return 0;
  return metersBetween(previous, current) / seconds;
}

export function routeCruiseMps(route) {
  const duration = Number(route?.durationSeconds);
  const distance = Number(route?.distanceMeters);
  if (!(duration > 0) || !(distance > 0)) return 0;
  return distance / duration;
}

export function routeProgressRatio(remainingMeters, totalMeters) {
  const total = Number(totalMeters);
  if (!(total > 0)) return 0;
  const left = Math.max(0, Number(remainingMeters) || 0);
  return Math.max(0, Math.min(1, 1 - left / total));
}

export function remainingAfter(route, progressMeters) {
  const total = route.distanceMeters || routeLengthMeters(route.coordinates);
  const remainingMeters = Math.max(0, total - Math.max(0, progressMeters));
  const fractionLeft = total > 0 ? remainingMeters / total : 0;
  return {
    remainingMeters,
    remainingSeconds: Math.max(0, (route.durationSeconds || 0) * fractionLeft),
  };
}
