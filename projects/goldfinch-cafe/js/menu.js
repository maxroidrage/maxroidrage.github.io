import { formatPrice } from "./shared.js";
import { REGULAR_MENU_EVENT, REGULAR_MENU_KEY, hasCustomMenu, loadMenu, priceLabel, priceNumber } from "./menu-store.js";

const section = document.querySelector(".menu-section");

const GROUPS = [
  { label: "Starters", cats: ["starter"] },
  { label: "Mains", cats: ["main"] },
  { label: "Desserts & drinks", cats: ["dessert", "drink"] },
];

function cardEl(item) {
  const li = document.createElement("li");
  li.className = "menu-card";
  const top = document.createElement("div");
  top.className = "special-card-top";
  const h = document.createElement("h3");
  h.textContent = item.name;
  const price = document.createElement("p");
  price.className = "price";
  const n = priceNumber(item.price);
  price.textContent = /^\d+(\.\d+)?$/.test(item.price) && Number.isFinite(n) ? formatPrice(n) : priceLabel(item.price);
  top.append(h, price);
  const desc = document.createElement("p");
  desc.textContent = item.description || "";
  li.append(top, desc);
  return li;
}

function render() {
  if (!section || !hasCustomMenu()) return;
  const items = loadMenu();
  section.querySelectorAll(".menu-group").forEach((g) => g.remove());
  const note = section.querySelector(".hours-note");
  const frag = document.createDocumentFragment();
  GROUPS.forEach((group) => {
    const inGroup = items.filter((i) => group.cats.includes(i.category));
    if (!inGroup.length) return;
    const wrap = document.createElement("div");
    wrap.className = "menu-group";
    const h = document.createElement("h3");
    h.className = "eyebrow";
    h.style.marginBottom = "0.7rem";
    h.textContent = group.label;
    const ul = document.createElement("ul");
    ul.className = "menu-grid";
    ul.append(...inGroup.map(cardEl));
    wrap.append(h, ul);
    frag.append(wrap);
  });
  if (note) note.before(frag);
  else section.append(frag);
}

render();
window.addEventListener("storage", (e) => {
  if (e.key === REGULAR_MENU_KEY || e.key === null) location.reload();
});
window.addEventListener(REGULAR_MENU_EVENT, render);
