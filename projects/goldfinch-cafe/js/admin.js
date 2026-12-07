import {
  CATEGORIES,
  LIMITS,
  STATUSES,
  createDb,
  formatDate,
  formatPrice,
  friendlyError,
  getSessionId,
  looksLikeContact,
  sanitize,
  statusLabel,
  todayISO,
} from "./shared.js";
import { downloadCanvas, drawSpecialGraphic, writeCaption } from "./social.js";

const db = createDb();
const form = document.getElementById("special-form");
const list = document.getElementById("admin-list");
const empty = document.getElementById("admin-empty");
const message = document.getElementById("form-message");
const socialPanel = document.getElementById("social-panel");
const socialCanvas = document.getElementById("social-canvas");
const socialCaption = document.getElementById("social-caption");
const socialMeta = document.getElementById("social-meta");
const downloadBtn = document.getElementById("download-graphic");
const copyBtn = document.getElementById("copy-caption");
const dateInput = document.getElementById("available_on");

if (dateInput && !dateInput.value) dateInput.value = todayISO();

function setMessage(text, kind) {
  if (!message) return;
  message.textContent = text || "";
  message.className = "form-message" + (kind ? ` is-${kind}` : "");
}

function selectedTags(root) {
  return Array.from(root.querySelectorAll('input[name="dietary_tags"]:checked')).map((el) => el.value);
}

async function loadMine() {
  const sessionId = getSessionId();
  const { data: mine, error: mineError } = await db
    .from("daily_specials")
    .select("id, dish_name, description, price, category, dietary_tags, available_on, status, is_seed, session_id, notify_status, updated_at")
    .eq("session_id", sessionId)
    .order("updated_at", { ascending: false });

  const { data: seeds, error: seedError } = await db
    .from("daily_specials")
    .select("id, dish_name, description, price, category, dietary_tags, available_on, status, is_seed, session_id, notify_status, updated_at")
    .eq("is_seed", true)
    .order("dish_name", { ascending: true });

  if (mineError || seedError) {
    if (empty) {
      empty.hidden = false;
      empty.textContent = "The manager board could not be loaded just now.";
    }
    return;
  }

  const seen = new Set();
  const rows = [];
  (mine || []).concat(seeds || []).forEach((row) => {
    if (seen.has(row.id)) return;
    seen.add(row.id);
    rows.push(row);
  });
  rows.sort((a, b) => Number(b.is_seed) - Number(a.is_seed) || String(b.updated_at).localeCompare(String(a.updated_at)));

  if (!list) return;
  if (!rows.length) {
    list.replaceChildren();
    if (empty) empty.hidden = false;
    return;
  }
  if (empty) empty.hidden = true;
  list.replaceChildren(...rows.map(rowEl));
}

function rowEl(item) {
  const art = document.createElement("article");
  art.className = "admin-card" + (item.status === "sold_out" ? " is-sold-out" : "");
  art.dataset.id = item.id;

  const h = document.createElement("h3");
  h.textContent = item.dish_name;
  const meta = document.createElement("p");
  meta.className = "admin-meta";
  meta.textContent = [
    formatPrice(item.price),
    item.category,
    formatDate(item.available_on),
    statusLabel(item.status),
    item.is_seed ? "seed" : "",
  ].filter(Boolean).join(" · ");
  const desc = document.createElement("p");
  desc.textContent = item.description || "";

  const actions = document.createElement("div");
  actions.className = "admin-actions";

  const canPublish = item.status === "draft";
  const canSold = item.status === "published";
  const canReopen = item.status === "sold_out";
  if (canPublish) actions.append(statusButton(item, "published", "Publish"));
  if (canSold) actions.append(statusButton(item, "sold_out", "Mark sold out"));
  if (canReopen) actions.append(statusButton(item, "published", "Back on the board"));
  if (item.status === "published" || item.status === "sold_out") {
    const graphic = document.createElement("button");
    graphic.type = "button";
    graphic.className = "btn btn-ghost";
    graphic.textContent = "Make a graphic";
    graphic.addEventListener("click", () => showGraphic(item));
    actions.append(graphic);
  }

  art.append(h, meta, desc, actions);
  return art;
}

function statusButton(item, status, label) {
  const btn = document.createElement("button");
  btn.type = "button";
  btn.className = status === "sold_out" ? "btn btn-warn" : "btn btn-primary";
  btn.textContent = label;
  btn.addEventListener("click", () => updateStatus(item, status, btn));
  return btn;
}

async function updateStatus(item, status, btn) {
  btn.disabled = true;
  const { error } = await db
    .from("daily_specials")
    .update({ status })
    .eq("id", item.id);
  if (error) {
    setMessage(friendlyError(error), "error");
    btn.disabled = false;
    return;
  }
  setMessage(
    status === "sold_out"
      ? `${item.dish_name} is marked sold out and will update on the public board.`
      : `${item.dish_name} is now ${status === "published" ? "on the public board" : status}.`,
    "ok"
  );
  await loadMine();
}

async function showGraphic(item) {
  if (!socialPanel || !socialCanvas) return;
  socialPanel.hidden = false;
  if (socialMeta) socialMeta.textContent = `${item.dish_name} · ${formatPrice(item.price)}`;
  await drawSpecialGraphic(socialCanvas, item);
  const caption = writeCaption(item);
  if (socialCaption) socialCaption.value = caption;
  socialPanel.scrollIntoView({ behavior: "smooth", block: "start" });
  if (downloadBtn) {
    downloadBtn.onclick = async () => {
      const slug = String(item.dish_name || "special")
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-|-$/g, "");
      try {
        await downloadCanvas(socialCanvas, `goldfinch-${slug || "special"}.png`);
      } catch (err) {
        setMessage("The graphic could not be downloaded.", "error");
      }
    };
  }
  if (copyBtn) {
    copyBtn.onclick = async () => {
      try {
        await navigator.clipboard.writeText(socialCaption.value);
        copyBtn.textContent = "Copied";
        setTimeout(() => { copyBtn.textContent = "Copy caption"; }, 1500);
      } catch (err) {
        socialCaption.select();
      }
    };
  }
}

form?.addEventListener("submit", async (event) => {
  event.preventDefault();
  const dish = sanitize(form.dish_name.value, LIMITS.name);
  const description = sanitize(form.description.value, LIMITS.description);
  const price = Number(form.price.value);
  const category = form.category.value;
  const available_on = form.available_on.value;
  const status = form.status.value;
  const tags = selectedTags(form);

  if (!dish) return setMessage("Add a dish name.", "error");
  if (looksLikeContact(dish) || looksLikeContact(description)) {
    return setMessage("Please don't include emails or phone numbers in the demo.", "error");
  }
  if (!Number.isFinite(price) || price < 0 || price > 99999) {
    return setMessage("Enter a price between 0 and 99,999.", "error");
  }
  if (!CATEGORIES.some((c) => c.value === category)) return setMessage("Choose a category.", "error");
  if (!available_on) return setMessage("Choose an available date.", "error");
  if (!STATUSES.some((s) => s.value === status)) return setMessage("Choose a status.", "error");

  const payload = {
    dish_name: dish,
    description,
    price,
    category,
    dietary_tags: tags,
    available_on,
    status,
    session_id: getSessionId(),
    is_seed: false,
  };

  const { data, error } = await db.from("daily_specials").insert(payload).select("id, dish_name, status").single();
  if (error) return setMessage(friendlyError(error), "error");

  setMessage(
    data.status === "published"
      ? `${data.dish_name} is now on the public board.`
      : `${data.dish_name} was saved as a ${data.status} special.`,
    "ok"
  );
  form.reset();
  if (dateInput) dateInput.value = todayISO();
  await loadMine();
  if (data.status === "published") {
    const { data: row } = await db
      .from("daily_specials")
      .select("id, dish_name, description, price, category, dietary_tags, available_on, status")
      .eq("id", data.id)
      .single();
    if (row) showGraphic(row);
  }
});

await loadMine();

db.channel("daily-specials-admin")
  .on("postgres_changes", { event: "*", schema: "public", table: "daily_specials" }, () => {
    loadMine();
  })
  .subscribe();
