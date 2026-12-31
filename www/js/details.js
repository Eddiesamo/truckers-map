// The place card that opens when a marker is tapped.
// It is a big bottom sheet instead of a tiny map bubble so it
// stays readable on a phone in a truck.

import { formatPlace, phoneHref } from "./places.js";

const root = document.querySelector("#details");
const kicker = document.querySelector("#details-kicker");
const title = document.querySelector("#details-title");
const brand = document.querySelector("#details-brand");
const address = document.querySelector("#details-address");
const warning = document.querySelector("#details-warning");
const facts = document.querySelector("#details-facts");
const amenities = document.querySelector("#details-amenities");
const emptyNote = document.querySelector("#details-empty");
const navigateButton = document.querySelector("#details-navigate");
const saveButton = document.querySelector("#details-save");
const distanceEl = document.querySelector("#details-distance");
const directions = document.querySelector("#details-directions");
const links = document.querySelector("#details-links");
const closeButton = document.querySelector("#details-close");
const reportForm = document.querySelector("#details-report");
const reportToggle = document.querySelector("#details-report-toggle");
const scaleBox = document.querySelector("#details-scale");
const scaleStatusEl = document.querySelector("#details-scale-status");
const scaleWhenEl = document.querySelector("#details-scale-when");
const scaleHistoryEl = document.querySelector("#details-scale-history");
const dieselInput = document.querySelector("#report-diesel");
const parkingInput = document.querySelector("#report-parking");
const showerInput = document.querySelector("#report-showers");

let onClose = () => {};
let onNavigate = () => {};
let onSave = () => {};
let onReport = () => {};
let onScale = () => {};
let currentPlace = null;

closeButton.addEventListener("click", () => {
  hideDetails();
});

navigateButton.addEventListener("click", () => {
  if (currentPlace) onNavigate(currentPlace);
});

saveButton?.addEventListener("click", () => {
  if (currentPlace) onSave(currentPlace);
});

reportForm?.addEventListener("submit", (event) => {
  event.preventDefault();
  if (!currentPlace) return;
  onReport(currentPlace, {
    dieselPrice: dieselInput?.value,
    parkingSpaces: parkingInput?.value,
    showers: showerInput?.value,
  });
});

reportToggle?.addEventListener("click", () => {
  if (!reportForm) return;
  const open = reportForm.hidden;
  reportForm.hidden = !open;
  reportToggle.setAttribute("aria-expanded", String(open));
  reportToggle.textContent = open ? "Hide stop info" : "Update stop info";
});

document.querySelector("#details-scale-open")?.addEventListener("click", () => {
  if (currentPlace) onScale(currentPlace, "open");
});
document.querySelector("#details-scale-closed")?.addEventListener("click", () => {
  if (currentPlace) onScale(currentPlace, "closed");
});

export function showDetails(place, closeHandler, navigateHandler, options = {}) {
  const info = formatPlace(place);
  onClose = closeHandler || (() => {});
  onNavigate = navigateHandler || (() => {});
  onSave = options.onSave || (() => {});
  onReport = options.onReport || (() => {});
  onScale = options.onScale || (() => {});
  currentPlace = place;
  if (reportForm) {
    const stop = place.category === "truck_stop" || place.category === "parking";
    const keepOpen = Boolean(options.keepReportOpen);
    reportForm.hidden = !stop || !keepOpen;
    if (reportToggle) {
      reportToggle.hidden = !stop;
      reportToggle.setAttribute("aria-expanded", String(stop && keepOpen));
      reportToggle.textContent = stop && keepOpen ? "Hide stop info" : "Update stop info";
    }
    if (dieselInput) dieselInput.value = options.dieselPrice || "";
    if (parkingInput) parkingInput.value = options.parkingSpaces || "";
    if (showerInput) showerInput.value = options.showers || "";
  } else if (reportToggle) {
    reportToggle.hidden = true;
  }
  if (scaleBox) {
    const scale = place.category === "weigh_station";
    const report = options.scaleReport || {};
    scaleBox.hidden = !scale;
    scaleBox.classList.toggle("is-closed", report.status === "closed");
    scaleBox.classList.toggle("is-stale", Boolean(report.stale));
    if (scaleStatusEl) scaleStatusEl.textContent = report.status === "closed" ? "CLOSED" : "OPEN";
    if (scaleWhenEl) scaleWhenEl.textContent = report.summary || "No driver report yet · assumed open";
    if (scaleHistoryEl) {
      scaleHistoryEl.replaceChildren();
      for (const item of report.history || []) {
        const row = document.createElement("li");
        row.className = item.status === "closed" ? "is-closed" : "is-open";
        row.textContent = `${item.status === "closed" ? "Closed" : "Open"} · ${options.formatReportAge ? options.formatReportAge(item.at) : ""}`;
        scaleHistoryEl.appendChild(row);
      }
      scaleHistoryEl.hidden = !(report.history || []).length;
    }
  }
  if (distanceEl) {
    distanceEl.textContent = options.distanceText || "";
    distanceEl.hidden = !options.distanceText;
  }
  if (saveButton) {
    saveButton.hidden = !info.canNavigate;
    saveButton.textContent = options.saved ? "Saved" : "Save";
    saveButton.setAttribute("aria-pressed", String(Boolean(options.saved)));
  }
  kicker.textContent = info.kicker;
  kicker.style.color = info.color;
  title.textContent = info.title;
  brand.textContent = info.brandLine;
  brand.hidden = !info.brandLine;
  address.textContent = info.address;
  address.hidden = !info.address;
  warning.textContent = info.warning;
  warning.hidden = !info.warning;

  amenities.replaceChildren();
  for (const amenity of info.amenities || []) {
    const item = document.createElement("li");
    item.textContent = amenity.label;
    item.classList.toggle("is-on", Boolean(amenity.on));
    amenities.appendChild(item);
  }
  amenities.hidden = !info.amenities?.length;

  facts.replaceChildren();
  for (const fact of info.facts) {
    const item = document.createElement("li");
    item.textContent = fact;
    facts.appendChild(item);
  }
  emptyNote.textContent = info.emptyNote;
  emptyNote.hidden = !info.emptyNote || place.category === "truck_stop";

  directions.hidden = false;
  navigateButton.hidden = !info.canNavigate;
  directions.classList.toggle("is-hazard", !info.canNavigate);

  links.replaceChildren();
  addLink(links, phoneHref(info.phone), info.phone);
  addLink(links, info.website, "Website");

  root.hidden = false;
}

export function hideDetails() {
  if (root.hidden) return;
  root.hidden = true;
  if (reportForm) reportForm.hidden = true;
  if (reportToggle) {
    reportToggle.hidden = true;
    reportToggle.setAttribute("aria-expanded", "false");
    reportToggle.textContent = "Update stop info";
  }
  currentPlace = null;
  onClose();
  onClose = () => {};
  onNavigate = () => {};
  onSave = () => {};
  onReport = () => {};
  onScale = () => {};
}

export function detailsAreOpen() {
  return !root.hidden;
}

function addLink(list, href, label) {
  if (!href || !label) return;
  const item = document.createElement("a");
  item.href = href;
  item.textContent = label;
  if (!href.startsWith("tel:")) {
    item.target = "_blank";
    item.rel = "noopener noreferrer";
  }
  list.appendChild(item);
}
