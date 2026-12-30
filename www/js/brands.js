// Brand badges for truck stops. These are simple color marks, not
// copied logo files, so a zoomed-out map can still show Pilot, Love's,
// TA, and the other major chains at a glance.

const BRANDS = [
  { id: "loves", label: "Love's", bg: "#f5c400", fg: "#1a1202", test: /love'?s|\blove\b/ },
  { id: "pilot", label: "Pilot", bg: "#d71920", fg: "#ffffff", test: /\bpilot\b/ },
  { id: "flyingj", label: "FJ", bg: "#f15a22", fg: "#ffffff", test: /flying\s*j/ },
  { id: "ta", label: "TA", bg: "#005eb8", fg: "#ffffff", test: /\bta\b|travelcenters/ },
  { id: "petro", label: "Petro", bg: "#003da5", fg: "#ffffff", test: /\bpetro\b/ },
  { id: "kwik", label: "Kwik", bg: "#e31837", fg: "#ffffff", test: /kwik\s*(trip|star)/ },
  { id: "casey", label: "Casey", bg: "#e10600", fg: "#ffffff", test: /casey/ },
  { id: "sapp", label: "Sapp", bg: "#0b6b3a", fg: "#ffffff", test: /sapp/ },
  { id: "roadys", label: "Roady's", bg: "#1f4e79", fg: "#ffffff", test: /roady/ },
  { id: "ambest", label: "AMBEST", bg: "#0f3d2e", fg: "#ffffff", test: /ambest/ },
  { id: "one9", label: "One9", bg: "#111827", fg: "#f5c400", test: /one9/ },
];

export function brandFor(place) {
  const tags = place?.tags || {};
  const text = [tags.brand, tags.name, tags.operator].filter(Boolean).join(" ").toLowerCase();
  return BRANDS.find((brand) => brand.test.test(text)) || null;
}

export function isMajorBrand(place) {
  return Boolean(brandFor(place));
}
