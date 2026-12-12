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
import {
  MENU_TABLE,
  addMenuItem,
  deleteMenuItem,
  fetchMenu,
  priceLabel,
  priceNumber,
  resetMenu,
  updateMenuItem,
} from "./menu-store.js";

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
  if (editingRegularId) return saveRegularFromSpecialForm({ dish, description, price, category });
  if (showOnSelect && showOnSelect.value === "regular") {
    return addRegularFromSpecialForm({ dish, description, price, category });
  }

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

// ---------------------------------------------------------------------------
// The regular menu (shared through Supabase) + "Today's special" checkbox/toggle
// ---------------------------------------------------------------------------

const menuForm = document.getElementById("menu-form");
const menuList = document.getElementById("menu-admin-list");
const menuMessage = document.getElementById("menu-message");
const menuReset = document.getElementById("menu-reset");
const regularEditActions = document.getElementById("regular-edit-actions");
const regularCancel = document.getElementById("regular-cancel");
const specialSubmit = form ? form.querySelector('button[type="submit"]') : null;
const showOnSelect = document.getElementById("show_on");
const specialCheckbox = document.getElementById("todays_special");
const specialCheckboxWrap = document.getElementById("todays-special-field");

let regularItems = [];
let menuOnline = true;
let editingRegularId = null;
let editingOriginalPrice = "";
let todaysRows = []; // non-seed specials dated today (draft, published, sold out)

function setMenuMessage(text, kind) {
  if (!menuMessage) return;
  menuMessage.textContent = text || "";
  menuMessage.className = "form-message" + (kind ? " is-" + kind : "");
}

function nameKey(value) {
  return String(value || "").trim().toLowerCase();
}

function liveRows(item) {
  return todaysRows.filter(
    (r) => nameKey(r.dish_name) === nameKey(item.name) && (r.status === "published" || r.status === "sold_out")
  );
}

// An item is today's special when a matching special is published (or sold out) on today's board.
function isTodaysSpecial(item) {
  return liveRows(item).length > 0;
}

async function loadTodaysRows() {
  const { data, error } = await db
    .from("daily_specials")
    .select("id, dish_name, status")
    .eq("available_on", todayISO())
    .eq("is_seed", false);
  if (!error) todaysRows = data || [];
}

async function publishRegularAsSpecial(item) {
  const price = priceNumber(item.price);
  if (!Number.isFinite(price) || price < 0 || price > 999.99) {
    return "Add a price between 0 and 999.99 before making it today's special.";
  }
  const { error } = await db.from("daily_specials").insert({
    dish_name: item.name,
    description: item.description || item.name,
    price,
    category: item.category,
    dietary_tags: [],
    available_on: todayISO(),
    status: "published",
    session_id: getSessionId(),
    is_seed: false,
  });
  return error ? friendlyError(error) : null;
}

async function setSpecialStatus(ids, status) {
  if (!ids.length) return null;
  const { error } = await db.from("daily_specials").update({ status }).in("id", ids);
  return error ? friendlyError(error) : null;
}

// Turn "Today's special" on or off for one regular-menu item (matches today's specials by name).
async function setTodaysSpecial(item, on) {
  if (on) {
    if (isTodaysSpecial(item)) return null;
    const draft = todaysRows.find((r) => nameKey(r.dish_name) === nameKey(item.name) && r.status === "draft");
    if (draft) return setSpecialStatus([draft.id], "published");
    return publishRegularAsSpecial(item);
  }
  return setSpecialStatus(liveRows(item).map((r) => r.id), "draft");
}

function categoryLabelSafe(value) {
  const found = CATEGORIES.find((c) => c.value === value);
  return found ? found.label : value || "";
}

function menuRowEl(item) {
  const art = document.createElement("article");
  art.className = "admin-card";
  art.dataset.menuId = item.id;

  const on = isTodaysSpecial(item);
  const h = document.createElement("h3");
  h.textContent = item.name;
  if (on) {
    const badge = document.createElement("span");
    badge.className = "special-badge";
    badge.textContent = "Today's special";
    h.append(" ", badge);
  }
  const meta = document.createElement("p");
  meta.className = "admin-meta";
  meta.textContent = [priceLabel(item.price), categoryLabelSafe(item.category)].filter(Boolean).join(" · ");
  const desc = document.createElement("p");
  desc.textContent = item.description || "";

  const actions = document.createElement("div");
  actions.className = "admin-actions";

  const toggleLabel = document.createElement("label");
  toggleLabel.className = "special-toggle";
  const toggle = document.createElement("input");
  toggle.type = "checkbox";
  toggle.checked = on;
  toggle.addEventListener("change", async () => {
    toggle.disabled = true;
    const want = toggle.checked;
    const err = await setTodaysSpecial(item, want);
    setMenuMessage(
      err ||
        (want
          ? item.name + " is now on today's specials board."
          : item.name + " was taken off today's specials board."),
      err ? "error" : "ok"
    );
    await refreshRegular();
  });
  toggleLabel.append(toggle, document.createTextNode(" Today's special"));

  const edit = document.createElement("button");
  edit.type = "button";
  edit.className = "btn btn-ghost";
  edit.textContent = "Edit";
  edit.addEventListener("click", () => startRegularEdit(item));

  const remove = document.createElement("button");
  remove.type = "button";
  remove.className = "btn btn-ghost";
  remove.textContent = "Remove";
  remove.addEventListener("click", async () => {
    remove.disabled = true;
    if (isTodaysSpecial(item)) await setTodaysSpecial(item, false);
    const err = await deleteMenuItem(db, item.id);
    if (!err && editingRegularId === item.id) stopRegularEdit();
    setMenuMessage(err || item.name + " was removed from the regular menu.", err ? "error" : "ok");
    await refreshRegular();
  });

  actions.append(toggleLabel, edit, remove);
  art.append(h, meta, desc, actions);
  return art;
}

function renderRegular() {
  if (!menuList) return;
  const items = regularItems.slice();
  menuList.replaceChildren(...items.map(menuRowEl));
  if (menuReset) menuReset.hidden = !menuOnline;
}

async function refreshRegular() {
  const res = await fetchMenu(db);
  regularItems = res.items;
  if (!res.ok && menuOnline) {
    setMenuMessage("The shared menu couldn't be reached, so the original items are shown. Changes can't be saved right now.", "error");
  }
  menuOnline = res.ok;
  await loadTodaysRows();
  renderRegular();
}

function startRegularEdit(item) {
  if (!form) return;
  editingRegularId = item.id;
  editingOriginalPrice = item.price;
  form.dish_name.value = item.name;
  form.description.value = item.description || "";
  const n = priceNumber(item.price);
  form.price.value = Number.isFinite(n) ? String(n) : "";
  form.category.value = item.category;
  if (dateInput) dateInput.value = todayISO();
  form.status.value = "published";
  form.querySelectorAll('input[name="dietary_tags"]').forEach((el) => { el.checked = false; });
  if (showOnSelect) showOnSelect.value = "regular";
  if (specialCheckbox) specialCheckbox.checked = isTodaysSpecial(item);
  if (specialSubmit) specialSubmit.textContent = "Save changes";
  if (regularEditActions) regularEditActions.hidden = false;
  setMessage("Editing " + item.name + " on the regular menu.", "");
  syncShowOn();
  form.scrollIntoView({ behavior: "smooth", block: "start" });
  form.dish_name.focus({ preventScroll: true });
}

function stopRegularEdit() {
  editingRegularId = null;
  editingOriginalPrice = "";
  if (specialSubmit) specialSubmit.textContent = "Save special";
  if (regularEditActions) regularEditActions.hidden = true;
  form?.reset();
  if (dateInput) dateInput.value = todayISO();
  syncShowOn();
}

function syncShowOn() {
  if (!showOnSelect || !specialCheckboxWrap) return;
  specialCheckboxWrap.hidden = !(showOnSelect.value === "regular" || Boolean(editingRegularId));
}

async function saveRegularFromSpecialForm(values) {
  const item = regularItems.find((i) => i.id === editingRegularId);
  if (!item) {
    stopRegularEdit();
    return setMessage("That regular menu item is no longer here.", "error");
  }
  const wasOn = isTodaysSpecial(item);
  const wantOn = specialCheckbox ? specialCheckbox.checked : wasOn;
  const oldRows = liveRows(item).map((r) => r.id);
  const keepPrice = Number.isFinite(priceNumber(editingOriginalPrice)) && String(priceNumber(editingOriginalPrice)) === String(values.price);
  const next = {
    name: values.dish,
    description: values.description,
    price: keepPrice ? editingOriginalPrice : formatPrice(values.price),
    category: values.category,
  };
  const { data, error } = await updateMenuItem(db, item.id, next);
  if (error) return setMessage(error, "error");

  let note = "";
  const renamed = nameKey(item.name) !== nameKey(next.name);
  if (wasOn && (renamed || !wantOn)) note = (await setSpecialStatus(oldRows, "draft")) || "";
  if (wantOn && (!wasOn || renamed)) {
    const err = await setTodaysSpecial({ ...item, ...next }, true);
    if (err) note = err;
  }
  const savedName = (data && data.name) || next.name;
  stopRegularEdit();
  setMessage(
    savedName + " was updated on the regular menu." + (note ? " " + note : wantOn ? " It's on today's specials board." : ""),
    note ? "error" : "ok"
  );
  await refreshRegular();
}

// Adding a new regular-menu item from the main form when "Show on" is The regular menu.
async function addRegularFromSpecialForm(values) {
  const next = {
    name: values.dish,
    description: values.description,
    price: formatPrice(values.price),
    category: values.category,
  };
  const wantSpecial = Boolean(specialCheckbox && specialCheckbox.checked);
  const { error } = await addMenuItem(db, next);
  if (error) return setMessage(error, "error");
  let note = "";
  if (wantSpecial) {
    await loadTodaysRows();
    note = (await setTodaysSpecial(next, true)) || "";
  }
  form.reset();
  if (dateInput) dateInput.value = todayISO();
  if (showOnSelect) showOnSelect.value = "regular";
  syncShowOn();
  setMessage(
    next.name + " was added to the regular menu." + (note ? " " + note : wantSpecial ? " It's also on today's specials board." : ""),
    note ? "error" : "ok"
  );
  await refreshRegular();
}

menuForm?.addEventListener("submit", async (event) => {
  event.preventDefault();
  const name = sanitize(menuForm.menu_name.value, LIMITS.name);
  const description = sanitize(menuForm.menu_description.value, LIMITS.description);
  const price = sanitize(menuForm.menu_price.value, 20);
  const category = menuForm.menu_category.value;
  const wantSpecial = Boolean(menuForm.menu_todays_special && menuForm.menu_todays_special.checked);

  if (!name) return setMenuMessage("Add an item name.", "error");
  if (looksLikeContact(name) || looksLikeContact(description)) {
    return setMenuMessage("Please don't include emails or phone numbers in the demo.", "error");
  }
  if (!price || !Number.isFinite(priceNumber(price))) return setMenuMessage("Add a price, like 12 or $5–9.", "error");
  if (!CATEGORIES.some((c) => c.value === category)) return setMenuMessage("Choose a category.", "error");

  const next = { name, description, price, category };
  const { error } = await addMenuItem(db, next);
  if (error) return setMenuMessage(error, "error");
  let note = "";
  if (wantSpecial) {
    await loadTodaysRows();
    note = (await setTodaysSpecial(next, true)) || "";
  }
  menuForm.reset();
  setMenuMessage(
    name + " was added to the regular menu." + (note ? " " + note : wantSpecial ? " It's also on today's specials board." : ""),
    note ? "error" : "ok"
  );
  await refreshRegular();
});

regularCancel?.addEventListener("click", () => {
  stopRegularEdit();
  setMessage("", "");
});

menuReset?.addEventListener("click", async () => {
  menuReset.disabled = true;
  for (const item of regularItems) {
    if (isTodaysSpecial(item)) await setTodaysSpecial(item, false);
  }
  const err = await resetMenu(db);
  if (!err && editingRegularId) stopRegularEdit();
  setMenuMessage(err || "The regular menu is back to the original demo items.", err ? "error" : "ok");
  menuReset.disabled = false;
  await refreshRegular();
});

showOnSelect?.addEventListener("change", syncShowOn);
syncShowOn();

await refreshRegular();
db.channel("goldfinch-menu-admin")
  .on("postgres_changes", { event: "*", schema: "public", table: MENU_TABLE }, () => {
    refreshRegular();
  })
  .on("postgres_changes", { event: "*", schema: "public", table: "daily_specials" }, () => {
    refreshRegular();
  })
  .subscribe();
