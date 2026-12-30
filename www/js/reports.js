// Driver reports for pump price, truck parking, and weigh-station
// status. Reports stay on this phone for the beta. Each scale report
// keeps the time it was made, so the card can show when a driver
// last called the station open or closed.

const KEY = "truckers-map-driver-reports";
const STALE_MS = 12 * 60 * 60 * 1000;
const HISTORY_LIMIT = 8;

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

export function saveScaleReport(id, status, now = Date.now()) {
  if (!id || (status !== "open" && status !== "closed")) return loadReports();
  const reports = loadReports();
  const current = reports[id] || {};
  const history = Array.isArray(current.scaleHistory) ? current.scaleHistory.slice() : [];
  history.unshift({ status, at: now });
  reports[id] = {
    ...current,
    scale: status,
    scaleUpdatedAt: now,
    scaleHistory: history.slice(0, HISTORY_LIMIT),
    updatedAt: now,
  };
  localStorage.setItem(KEY, JSON.stringify(reports));
  return reports;
}

export function scaleStatus(id, reports = loadReports(), now = Date.now()) {
  const report = reportFor(id, reports);
  const history = scaleHistory(report);
  const last = history[0] || null;
  if (!last) {
    return {
      status: "open",
      updatedAt: null,
      source: "default",
      stale: false,
      history: [],
      summary: "No driver report yet · assumed open",
    };
  }
  const stale = now - Number(last.at || 0) >= STALE_MS;
  const word = last.status === "closed" ? "closed" : "open";
  return {
    status: word,
    updatedAt: last.at,
    source: "driver",
    stale,
    history,
    summary: `Last reported ${word} · ${formatReportAge(last.at, now)}${stale ? " · report is old" : ""}`,
  };
}

export function formatReportAge(at, now = Date.now()) {
  const ms = Math.max(0, now - Number(at || 0));
  const minutes = Math.round(ms / 60000);
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} hr ago`;
  const days = Math.round(hours / 24);
  return `${days} day${days === 1 ? "" : "s"} ago`;
}

function scaleHistory(report) {
  if (Array.isArray(report?.scaleHistory) && report.scaleHistory.length) {
    return report.scaleHistory.filter((item) => item?.status === "open" || item?.status === "closed");
  }
  if (report?.scale === "open" || report?.scale === "closed") {
    return [{ status: report.scale, at: report.scaleUpdatedAt || report.updatedAt || 0 }];
  }
  return [];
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
