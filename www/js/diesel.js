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
  const region = regionForState(place?.tags?.["addr:state"]);
  return table[region] || table.us || null;
}

export function formatDieselPrice(value) {
  const price = Number(value);
  if (!Number.isFinite(price)) return "";
  return `$${price.toFixed(2)}`;
}
