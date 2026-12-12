import { createDb } from "./shared.js";
import { MENU_TABLE, fetchMenu, priceLabel } from "./menu-store.js";

const section = document.querySelector(".menu-section");
const db = createDb();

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
  price.textContent = priceLabel(item.price);
  top.append(h, price);
  const desc = document.createElement("p");
  desc.textContent = item.description || "";
  li.append(top, desc);
  return li;
}

async function render() {
  if (!section) return;
  const { items, ok } = await fetchMenu(db);
  if (!ok) return; // keep the original menu markup already on the page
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

await render();
db.channel("goldfinch-menu-public")
  .on("postgres_changes", { event: "*", schema: "public", table: MENU_TABLE }, () => {
    render();
  })
  .subscribe();
