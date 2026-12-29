// Truck profile settings. The driver enters cab units; routing and
// restriction checks use meters and metric tons.

const STORAGE_KEY = "truckers-map-truck-profile";

export const DEFAULT_TRUCK_PROFILE = {
  heightFt: 13,
  heightIn: 6,
  widthFt: 8.5,
  lengthFt: 70,
  weightLb: 80000,
  axles: 5,
  hazmat: false,
};

export function loadTruckProfile() {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY));
    return normalizeProfile(saved);
  } catch {
    return { ...DEFAULT_TRUCK_PROFILE };
  }
}

export function saveTruckProfile(profile) {
  const next = normalizeProfile(profile);
  localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  return next;
}

export function normalizeProfile(raw) {
  const source = raw && typeof raw === "object" ? raw : {};
  return {
    heightFt: clamp(source.heightFt, 8, 16, DEFAULT_TRUCK_PROFILE.heightFt),
    heightIn: clamp(source.heightIn, 0, 11, DEFAULT_TRUCK_PROFILE.heightIn),
    widthFt: clamp(source.widthFt, 6, 12, DEFAULT_TRUCK_PROFILE.widthFt),
    lengthFt: clamp(source.lengthFt, 20, 120, DEFAULT_TRUCK_PROFILE.lengthFt),
    weightLb: clamp(source.weightLb, 10000, 120000, DEFAULT_TRUCK_PROFILE.weightLb),
    axles: Math.round(clamp(source.axles, 2, 11, DEFAULT_TRUCK_PROFILE.axles)),
    hazmat: Boolean(source.hazmat),
  };
}

function clamp(value, min, max, fallback) {
  const number = Number(value);
  if (!Number.isFinite(number)) return fallback;
  return Math.min(max, Math.max(min, number));
}

export function profileToMetric(profile) {
  const truck = normalizeProfile(profile);
  const heightM = (truck.heightFt * 12 + truck.heightIn) * 0.0254;
  const widthM = truck.widthFt * 0.3048;
  const lengthM = truck.lengthFt * 0.3048;
  const weightTons = truck.weightLb / 2204.6226218;
  return {
    ...truck,
    heightM,
    widthM,
    lengthM,
    weightTons,
    axleLoadTons: weightTons / truck.axles,
  };
}

export function formatProfileSummary(profile) {
  const truck = normalizeProfile(profile);
  const hazmat = truck.hazmat ? "hazmat" : "no hazmat";
  return `${truck.heightFt}'${truck.heightIn}" · ${truck.widthFt} ft wide · ${truck.lengthFt} ft · ${Math.round(truck.weightLb).toLocaleString()} lb · ${truck.axles} axles · ${hazmat}`;
}
