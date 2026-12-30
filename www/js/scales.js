// Weigh-station pass-by rules.
// A scale stays open unless a driver taps Closed while passing it.
// Driving past without that tap records the station as open.

export const SCALE_ENTER_METERS = 700;
export const SCALE_LEAVE_METERS = 1000;

export function nearbyScales(places, fix, maxMeters = SCALE_LEAVE_METERS) {
  if (!fix || !places?.length) return [];
  return places
    .filter((place) => place.category === "weigh_station")
    .map((place) => ({ place, meters: distanceMeters(fix, place) }))
    .filter((hit) => hit.meters <= maxMeters)
    .sort((a, b) => a.meters - b.meters);
}

export function passByUpdate(passing, place, meters) {
  const id = place.id;
  const current = passing.get(id) || { inside: false, closedTapped: false };
  if (meters <= SCALE_ENTER_METERS) {
    passing.set(id, { ...current, inside: true });
    return { id, action: "show" };
  }
  if (current.inside && meters >= SCALE_LEAVE_METERS) {
    passing.delete(id);
    return { id, action: current.closedTapped ? "left-closed" : "left-open" };
  }
  return { id, action: "none" };
}

function distanceMeters(a, b) {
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
