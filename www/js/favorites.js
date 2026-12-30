// Saved places stay on this phone. Hammer keeps favorites on the
// device too, so a driver can jump back to a yard or a regular stop.

const KEY = "truckers-map-favorites";

export function loadFavorites() {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY));
    if (!Array.isArray(saved)) return [];
    return saved.filter((item) => item?.label && Number.isFinite(item.lat) && Number.isFinite(item.lon));
  } catch {
    return [];
  }
}

export function isFavorite(place, favorites = loadFavorites()) {
  const id = placeKey(place);
  return favorites.some((item) => item.id === id);
}

export function toggleFavorite(place) {
  const id = placeKey(place);
  const current = loadFavorites();
  const next = current.some((item) => item.id === id)
    ? current.filter((item) => item.id !== id)
    : [favoriteFromPlace(place), ...current].slice(0, 20);
  localStorage.setItem(KEY, JSON.stringify(next));
  return next;
}

export function favoriteFromPlace(place) {
  const tags = place.tags || {};
  const label = place.label || tags.name || tags.brand || tags.operator || "Saved place";
  return {
    id: placeKey(place),
    label,
    lat: Number(place.lat),
    lon: Number(place.lon),
    kind: place.kind || place.category || "",
  };
}

function placeKey(place) {
  if (place?.id) return String(place.id);
  return `${Number(place?.lat).toFixed(5)},${Number(place?.lon).toFixed(5)}`;
}
