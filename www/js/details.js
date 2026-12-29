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
const emptyNote = document.querySelector("#details-empty");
const google = document.querySelector("#details-google");
const apple = document.querySelector("#details-apple");
const navigateButton = document.querySelector("#details-navigate");
const directions = document.querySelector("#details-directions");
const links = document.querySelector("#details-links");
const closeButton = document.querySelector("#details-close");

let onClose = () => {};
let onNavigate = () => {};
let currentPlace = null;

closeButton.addEventListener("click", () => {
  hideDetails();
});

navigateButton.addEventListener("click", () => {
  if (currentPlace) onNavigate(currentPlace);
});

export function showDetails(place, closeHandler, navigateHandler) {
  const info = formatPlace(place);
  onClose = closeHandler || (() => {});
  onNavigate = navigateHandler || (() => {});
  currentPlace = place;
  kicker.textContent = info.kicker;
  kicker.style.color = info.color;
  title.textContent = info.title;
  brand.textContent = info.brandLine;
  brand.hidden = !info.brandLine;
  address.textContent = info.address;
  address.hidden = !info.address;
  warning.textContent = info.warning;
  warning.hidden = !info.warning;

  facts.replaceChildren();
  for (const fact of info.facts) {
    const item = document.createElement("li");
    item.textContent = fact;
    facts.appendChild(item);
  }
  emptyNote.textContent = info.emptyNote;
  emptyNote.hidden = !info.emptyNote;

  google.href = info.googleUrl;
  apple.href = info.appleUrl;
  directions.hidden = false;
  navigateButton.hidden = !info.canNavigate;
  directions.classList.toggle("is-hazard", !info.canNavigate);

  links.replaceChildren();
  addLink(links, phoneHref(info.phone), info.phone);
  addLink(links, info.website, "Website");
  addLink(links, info.osmUrl, "OpenStreetMap data");

  root.hidden = false;
}

export function hideDetails() {
  if (root.hidden) return;
  root.hidden = true;
  currentPlace = null;
  onClose();
  onClose = () => {};
  onNavigate = () => {};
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
