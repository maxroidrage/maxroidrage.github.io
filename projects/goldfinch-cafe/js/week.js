import {
  categoryLabel,
  createDb,
  formatDate,
  formatPrice,
  tagLabel,
  todayISO,
  weekRangeISO,
} from "./shared.js";

const db = createDb();
const list = document.getElementById("week-board");
const empty = document.getElementById("week-empty");
const rangeEl = document.getElementById("week-range");
const { start, end } = weekRangeISO(todayISO());
if (rangeEl) rangeEl.textContent = `${formatDate(start)} – ${formatDate(end)}`;

function cardEl(item) {
  const art = document.createElement("article");
  art.className = "special-card" + (item.status === "sold_out" ? " is-sold-out" : "");
  const top = document.createElement("div");
  top.className = "special-card-top";
  const cat = document.createElement("p");
  cat.className = "eyebrow";
  cat.textContent = `${formatDate(item.available_on)} · ${categoryLabel(item.category)}`;
  const price = document.createElement("p");
  price.className = "price";
  price.textContent = formatPrice(item.price);
  top.append(cat, price);
  const h = document.createElement("h3");
  h.textContent = item.dish_name;
  const desc = document.createElement("p");
  desc.textContent = item.description || "";
  art.append(top, h, desc);
  if (item.status === "sold_out") {
    const flag = document.createElement("p");
    flag.className = "sold-flag";
    flag.textContent = "Sold out";
    art.append(flag);
  }
  const tags = document.createElement("ul");
  tags.className = "tag-list";
  (item.dietary_tags || []).forEach((t) => {
    const li = document.createElement("li");
    li.textContent = tagLabel(t);
    tags.append(li);
  });
  if (tags.childElementCount) art.append(tags);
  return art;
}

const { data, error } = await db
  .from("daily_specials")
  .select("id, dish_name, description, price, category, dietary_tags, available_on, status")
  .gte("available_on", start)
  .lte("available_on", end)
  .in("status", ["published", "sold_out"])
  .order("available_on", { ascending: true });

if (error || !data || !data.length) {
  if (empty) empty.hidden = false;
} else if (list) {
  if (empty) empty.hidden = true;
  list.replaceChildren(...data.map(cardEl));
}

db.channel("daily-specials-week")
  .on("postgres_changes", { event: "*", schema: "public", table: "daily_specials" }, async () => {
    const again = await db
      .from("daily_specials")
      .select("id, dish_name, description, price, category, dietary_tags, available_on, status")
      .gte("available_on", start)
      .lte("available_on", end)
      .in("status", ["published", "sold_out"])
      .order("available_on", { ascending: true });
    if (!list) return;
    if (!again.data || !again.data.length) {
      list.replaceChildren();
      if (empty) empty.hidden = false;
    } else {
      if (empty) empty.hidden = true;
      list.replaceChildren(...again.data.map(cardEl));
    }
  })
  .subscribe();
