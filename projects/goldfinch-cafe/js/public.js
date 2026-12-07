import {
  categoryLabel,
  createDb,
  formatDate,
  formatPrice,
  tagLabel,
  todayISO,
} from "./shared.js";

const db = createDb();
const board = document.getElementById("specials-board");
const empty = document.getElementById("specials-empty");
const headingDate = document.getElementById("specials-date");
const live = document.getElementById("specials-live");

if (headingDate) headingDate.textContent = formatDate(todayISO());

function announce(text) {
  if (live) live.textContent = text;
}

function cardEl(item) {
  const art = document.createElement("article");
  art.className = "special-card" + (item.status === "sold_out" ? " is-sold-out" : "");
  art.dataset.id = item.id;

  const top = document.createElement("div");
  top.className = "special-card-top";
  const cat = document.createElement("p");
  cat.className = "eyebrow";
  cat.textContent = categoryLabel(item.category);
  const price = document.createElement("p");
  price.className = "price";
  price.textContent = formatPrice(item.price);
  top.append(cat, price);

  const h = document.createElement("h3");
  h.textContent = item.dish_name;

  const desc = document.createElement("p");
  desc.textContent = item.description || "";

  const tags = document.createElement("ul");
  tags.className = "tag-list";
  (item.dietary_tags || []).forEach((t) => {
    const li = document.createElement("li");
    li.textContent = tagLabel(t);
    tags.append(li);
  });

  art.append(top, h, desc);
  if (item.status === "sold_out") {
    const flag = document.createElement("p");
    flag.className = "sold-flag";
    flag.textContent = "Sold out";
    art.append(flag);
  }
  if (tags.childElementCount) art.append(tags);
  return art;
}

function render(items) {
  const list = (items || []).slice().sort((a, b) => {
    const order = { starter: 0, main: 1, dessert: 2, drink: 3 };
    return (order[a.category] ?? 9) - (order[b.category] ?? 9) || a.dish_name.localeCompare(b.dish_name);
  });
  if (!board) return;
  board.replaceChildren(...list.map(cardEl));
  if (empty) empty.hidden = list.length > 0;
}

async function loadToday() {
  const { data, error } = await db
    .from("daily_specials")
    .select("id, dish_name, description, price, category, dietary_tags, available_on, status, notify_status, sheet_logged_at, updated_at")
    .eq("available_on", todayISO())
    .in("status", ["published", "sold_out"])
    .order("updated_at", { ascending: false });
  if (error) {
    if (empty) {
      empty.hidden = false;
      empty.textContent = "The specials board could not be loaded just now.";
    }
    return [];
  }
  render(data);
  updateLog(data);
  return data || [];
}

function formatStamp(iso) {
  if (!iso) return "";
  return new Date(iso).toLocaleString("en-US", {
    timeZone: "America/Chicago",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  }) + " CT";
}

function setStep(el, state, meta, flag) {
  el.classList.remove("is-ready", "is-done", "is-skipped");
  if (state) el.classList.add(state);
  const metaEl = el.querySelector(".step-meta");
  const flagEl = el.querySelector(".step-flag");
  if (metaEl) metaEl.textContent = meta || el.getAttribute("data-idle-meta") || "";
  if (flagEl) flagEl.textContent = flag || "Waiting";
}

function updateLog(items) {
  const steps = document.querySelectorAll(".auto-step");
  if (!steps.length) return;
  const published = (items || [])
    .filter((s) => s.status === "published" || s.status === "sold_out")
    .sort((a, b) => String(b.updated_at || "").localeCompare(String(a.updated_at || "")));
  const latest = published[0];

  const step1 = document.querySelector('.auto-step[data-step="1"]');
  const step2 = document.querySelector('.auto-step[data-step="2"]');
  const step3 = document.querySelector('.auto-step[data-step="3"]');
  const step4 = document.querySelector('.auto-step[data-step="4"]');
  const step5 = document.querySelector('.auto-step[data-step="5"]');

  if (latest) {
    setStep(step1, "is-done", `${latest.dish_name} was published for ${formatDate(latest.available_on)}.`, "Done");
    setStep(step2, "is-done", "The public board updated as soon as the special was published — no page refresh needed.", "Live");
  } else {
    setStep(step1, "", null, "Waiting");
    setStep(step2, "", null, "Waiting");
  }

  if (latest && latest.notify_status === "sent") {
    const when = formatStamp(latest.sheet_logged_at);
    setStep(step3, "is-done", when ? `Logged to the Specials sheet at ${when}.` : "Logged to the Specials sheet.", "Logged to sheet");
    setStep(step4, "is-done", when ? `Subscriber email triggered at ${when}.` : "The sheet row triggers the Zap, which emails a stand-in subscriber.", "Email triggered");
  } else if (latest && latest.notify_status === "skipped_rate_limit") {
    setStep(step3, "is-skipped", "This one was skipped because the hourly cap of five sheet rows was reached.", "Skipped");
    setStep(step4, "is-skipped", "No email was sent for this special.", "Skipped");
  } else {
    setStep(step3, "is-ready", step3.getAttribute("data-idle-meta"), "Waiting");
    setStep(step4, "is-ready", step4.getAttribute("data-idle-meta"), "Waiting");
  }

  if (step5) {
    setStep(
      step5,
      "is-ready",
      "A square graphic and a caption can be generated on the manager board. Nothing is posted to a social account.",
      "Ready in-browser"
    );
  }
}

await loadToday();

db.channel("daily-specials-public")
  .on(
    "postgres_changes",
    { event: "*", schema: "public", table: "daily_specials" },
    () => {
      loadToday().then((rows) => {
        announce("The specials board just updated.");
        return rows;
      });
    }
  )
  .subscribe();
