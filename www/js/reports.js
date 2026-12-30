// Driver reports for pump price, truck parking, and weigh-station
// status. Reports stay on this phone for the beta. A closed scale
// stays closed for 12 hours, then returns to open unless someone
// reports it closed again.

const KEY = "truckers-map-driver-reports";
const CLOSED_MS = 12 * 60 * 60 * 1000;

export function loadReports() {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) || "{}");
    return saved && typeof saved === "object" ? saved : {};
  } catch {
    return {};
  }
}

export function saveReport(id, patch) {
  if (!id) return loadReports();
  const reports = loadReports();
  reports[id] = { ...(reports[id] || {}), ...patch, updatedAt: Date.now() };
  localStorage.setItem(KEY, JSON.stringify(reports));
  return reports;
}

export function reportFor(id, reports = loadReports()) {
  return reports?.[id] || null;
}

export function scaleStatus(id, reports = loadReports(), now = Date.now()) {
  const report = reportFor(id, reports);
  if (report?.scale === "closed" && now - Number(report.updatedAt || 0) < CLOSED_MS) {
    return { status: "closed", updatedAt: report.updatedAt, source: "driver" };
  }
  return {
    status: "open",
    updatedAt: report?.scale === "open" ? report.updatedAt : null,
    source: report?.scale === "open" ? "driver" : "default",
  };
}

export function parkingLabel(place, reports = loadReports()) {
  const report = reportFor(place?.id, reports);
  if (Number.isFinite(report?.parkingSpaces)) return `${report.parkingSpaces} truck spaces`;
  const tags = place?.tags || {};
  if (tags["capacity:hgv"]) return `${tags["capacity:hgv"]} truck spaces`;
  if (tags.capacity && place?.category === "parking") return `${tags.capacity} spaces`;
  return "";
}

export function dieselLabel(place, areaPrice, reports = loadReports()) {
  const report = reportFor(place?.id, reports);
  if (Number.isFinite(report?.dieselPrice)) {
    return { text: `Diesel ${formatMoney(report.dieselPrice)}`, kind: "driver" };
  }
  if (areaPrice?.price) {
    return { text: `Area diesel ${formatMoney(areaPrice.price)}`, kind: "area" };
  }
  return { text: "", kind: "" };
}

function formatMoney(value) {
  return `$${Number(value).toFixed(2)}`;
}
