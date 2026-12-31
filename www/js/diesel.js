// Weekly EIA diesel averages by region, plus the driver's own pump
// price when someone has reported one. EIA does not publish a live
// price for every truck stop, so the card says which kind of price
// it is showing.

const PRICE_URL = "https://mondaydiesel.com/api/v1/latest.json";
const CACHE_KEY = "truckers-map-diesel-prices";
const CACHE_MS = 6 * 60 * 60 * 1000;

const STATE_REGION = {
  CT: "new-england", ME: "new-england", MA: "new-england", NH: "new-england", RI: "new-england", VT: "new-england",
  DE: "central-atlantic", DC: "central-atlantic", MD: "central-atlantic", NJ: "central-atlantic", NY: "central-atlantic", PA: "central-atlantic",
  FL: "lower-atlantic", GA: "lower-atlantic", NC: "lower-atlantic", SC: "lower-atlantic", VA: "lower-atlantic", WV: "lower-atlantic",
  IL: "midwest", IN: "midwest", IA: "midwest", KS: "midwest", KY: "midwest", MI: "midwest", MN: "midwest", MO: "midwest",
  NE: "midwest", ND: "midwest", OH: "midwest", OK: "midwest", SD: "midwest", TN: "midwest", WI: "midwest",
  AL: "gulf-coast", AR: "gulf-coast", LA: "gulf-coast", MS: "gulf-coast", NM: "gulf-coast", TX: "gulf-coast",
  CO: "rocky-mountain", ID: "rocky-mountain", MT: "rocky-mountain", UT: "rocky-mountain", WY: "rocky-mountain",
  AK: "west-coast", AZ: "west-coast", CA: "california", HI: "west-coast", NV: "west-coast", OR: "west-coast", WA: "west-coast",
};

const STATE_NAMES = {
  alabama: "AL", alaska: "AK", arizona: "AZ", arkansas: "AR", california: "CA", colorado: "CO", connecticut: "CT",
  delaware: "DE", "district of columbia": "DC", florida: "FL", georgia: "GA", hawaii: "HI", idaho: "ID", illinois: "IL",
  indiana: "IN", iowa: "IA", kansas: "KS", kentucky: "KY", louisiana: "LA", maine: "ME", maryland: "MD",
  massachusetts: "MA", michigan: "MI", minnesota: "MN", mississippi: "MS", missouri: "MO", montana: "MT", nebraska: "NE",
  nevada: "NV", "new hampshire": "NH", "new jersey": "NJ", "new mexico": "NM", "new york": "NY", "north carolina": "NC",
  "north dakota": "ND", ohio: "OH", oklahoma: "OK", oregon: "OR", pennsylvania: "PA", "rhode island": "RI",
  "south carolina": "SC", "south dakota": "SD", tennessee: "TN", texas: "TX", utah: "UT", vermont: "VT", virginia: "VA",
  washington: "WA", "west virginia": "WV", wisconsin: "WI", wyoming: "WY",
};

let prices = null;

export function regionForState(state) {
  const code = stateCode(state);
  return STATE_REGION[code] || "us";
}

// Approximate state boxes, used when a truck stop has no addr:state tag.
// EIA diesel averages are regional, so a nearby-state miss on a border
// still lands in the right price band far more often than the US average.
const STATE_BOXES = [
  ["AL", 30.22, 35.01, -88.47, -84.89],
  ["AK", 51.21, 71.39, -179.15, -129.98],
  ["AZ", 31.33, 37.00, -114.82, -109.04],
  ["AR", 33.00, 36.50, -94.62, -89.64],
  ["CA", 32.53, 42.01, -124.41, -114.13],
  ["CO", 36.99, 41.00, -109.06, -102.04],
  ["CT", 40.98, 42.05, -73.73, -71.79],
  ["DE", 38.45, 39.84, -75.79, -75.05],
  ["DC", 38.79, 38.995, -77.12, -76.91],
  ["FL", 24.52, 31.00, -87.63, -80.03],
  ["GA", 30.36, 35.00, -85.61, -80.84],
  ["HI", 18.91, 22.24, -160.25, -154.81],
  ["ID", 41.99, 49.00, -117.24, -111.04],
  ["IL", 36.97, 42.51, -91.51, -87.02],
  ["IN", 37.77, 41.76, -88.10, -84.78],
  ["IA", 40.38, 43.50, -96.64, -90.14],
  ["KS", 36.99, 40.00, -102.05, -94.59],
  ["KY", 36.50, 39.15, -89.57, -81.96],
  ["LA", 28.93, 33.02, -94.04, -88.82],
  ["ME", 43.06, 47.46, -71.08, -66.95],
  ["MD", 37.91, 39.72, -79.49, -75.05],
  ["MA", 41.24, 42.89, -73.51, -69.93],
  ["MI", 41.70, 48.19, -90.42, -82.41],
  ["MN", 43.50, 49.38, -97.24, -89.49],
  ["MS", 30.17, 34.996, -91.66, -88.10],
  ["MO", 35.996, 40.61, -95.77, -89.10],
  ["MT", 44.36, 49.00, -116.05, -104.04],
  ["NE", 40.00, 43.00, -104.05, -95.31],
  ["NV", 35.00, 42.00, -120.01, -114.04],
  ["NH", 42.70, 45.31, -72.56, -70.70],
  ["NJ", 38.93, 41.36, -75.56, -73.89],
  ["NM", 31.33, 37.00, -109.05, -103.00],
  ["NY", 40.50, 45.02, -79.76, -71.86],
  ["NC", 33.84, 36.59, -84.32, -75.46],
  ["ND", 45.94, 49.00, -104.05, -96.55],
  ["OH", 38.40, 41.98, -84.82, -80.52],
  ["OK", 33.62, 37.00, -103.00, -94.43],
  ["OR", 41.99, 46.29, -124.57, -116.46],
  ["PA", 39.72, 42.27, -80.52, -74.69],
  ["RI", 41.15, 42.02, -71.86, -71.12],
  ["SC", 32.03, 35.22, -83.35, -78.54],
  ["SD", 42.48, 45.95, -104.06, -96.44],
  ["TN", 34.98, 36.68, -90.31, -81.65],
  ["TX", 25.84, 36.50, -106.65, -93.51],
  ["UT", 37.00, 42.00, -114.05, -109.04],
  ["VT", 42.73, 45.02, -73.44, -71.46],
  ["VA", 36.54, 39.47, -83.68, -75.24],
  ["WA", 45.54, 49.00, -124.73, -116.92],
  ["WV", 37.20, 40.64, -82.64, -77.72],
  ["WI", 42.49, 47.08, -92.89, -86.25],
  ["WY", 40.99, 45.01, -111.06, -104.05],
];

export function stateFromLatLon(lat, lon) {
  const y = Number(lat);
  const x = Number(lon);
  if (!Number.isFinite(y) || !Number.isFinite(x)) return "";
  const hits = STATE_BOXES.filter(([, minLat, maxLat, minLon, maxLon]) => (
    y >= minLat && y <= maxLat && x >= minLon && x <= maxLon
  ));
  if (!hits.length) return "";
  hits.sort((a, b) => (a[2] - a[1]) * (a[4] - a[3]) - (b[2] - b[1]) * (b[4] - b[3]));
  return hits[0][0];
}

export function stateCode(state) {
  const text = String(state || "").trim();
  if (/^[A-Za-z]{2}$/.test(text)) return text.toUpperCase();
  return STATE_NAMES[text.toLowerCase()] || "";
}

export function parseDieselPayload(payload) {
  const regions = {};
  for (const item of payload?.data || []) {
    if (!String(item.id || "").startsWith("region/") && item.id !== "number/doe-diesel-price") continue;
    const key = item.id === "number/doe-diesel-price" ? "us" : item.id.slice("region/".length);
    const value = Number(item.values?.[0]?.value);
    if (!Number.isFinite(value)) continue;
    regions[key] = {
      price: value,
      date: item.values?.[0]?.date || payload.data_as_of || "",
      name: item.values?.[0]?.series || item.title || key,
    };
  }
  return regions;
}

export async function loadDieselPrices() {
  if (prices) return prices;
  try {
    const cached = JSON.parse(localStorage.getItem(CACHE_KEY) || "null");
    if (cached?.savedAt && Date.now() - cached.savedAt < CACHE_MS && cached.regions) {
      prices = cached.regions;
      return prices;
    }
  } catch {
    // Ignore a bad cache and download again.
  }
  const response = await fetch(PRICE_URL);
  if (!response.ok) throw new Error("Diesel prices failed to load.");
  prices = parseDieselPayload(await response.json());
  try {
    localStorage.setItem(CACHE_KEY, JSON.stringify({ savedAt: Date.now(), regions: prices }));
  } catch {
    // Price cache is optional.
  }
  return prices;
}

export function areaDieselPrice(place, table = prices) {
  if (!table) return null;
  const tagged = place?.tags?.["addr:state"] || place?.tags?.state;
  const code = stateCode(tagged) || stateFromLatLon(place?.lat, place?.lon);
  const region = regionForState(code);
  return table[region] || table.us || null;
}

export function formatDieselPrice(value) {
  const price = Number(value);
  if (!Number.isFinite(price)) return "";
  return `$${price.toFixed(2)}`;
}
