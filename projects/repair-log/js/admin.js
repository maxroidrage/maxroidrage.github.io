import {
  APPLIANCES,
  LIMITS,
  TECHS,
  createDb,
  excerpt,
  formatDate,
  friendlyError,
  getSessionId,
  looksLikeContact,
  remainingSubmits,
  recordLocalSubmit,
  sanitize,
  statusLabel,
} from "./shared.js";

const db = createDb();
const sessionId = getSessionId();

const form = document.getElementById("job-form");
const employeeSelect = document.getElementById("employee-select");
const employeeCustom = document.getElementById("employee-custom");
const appliance = document.getElementById("appliance");
const model = document.getElementById("model");
const notes = document.getElementById("notes");
const notesCount = document.getElementById("notes-count");
const completedOn = document.getElementById("completed-on");
const status = document.getElementById("status");
const formStatus = document.getElementById("form-status");
const submitBtn = document.getElementById("submit-btn");
const remainEl = document.getElementById("remain-count");
const listEl = document.getElementById("job-list");
const listEmpty = document.getElementById("list-empty");
const listLive = document.getElementById("list-live");

function todayISO() {
  const d = new Date();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${d.getFullYear()}-${m}-${day}`;
}

function fillSelects() {
  for (const name of TECHS) {
    const opt = document.createElement("option");
    opt.value = name;
    opt.textContent = name;
    employeeSelect.append(opt);
  }
  const custom = document.createElement("option");
  custom.value = "__custom__";
  custom.textContent = "Other technician…";
  employeeSelect.append(custom);

  for (const name of APPLIANCES) {
    const opt = document.createElement("option");
    opt.value = name;
    opt.textContent = name;
    appliance.append(opt);
  }
}

function toggleCustomEmployee() {
  const isCustom = employeeSelect.value === "__custom__";
  employeeCustom.hidden = !isCustom;
  employeeCustom.required = isCustom;
  if (isCustom) employeeCustom.focus();
}

function toggleCompletedDate() {
  const needed = status.value === "completed";
  completedOn.required = needed;
  completedOn.disabled = !needed;
  if (needed && !completedOn.value) completedOn.value = todayISO();
  if (!needed) completedOn.value = "";
}

function setFieldError(input, message) {
  const wrap = input.closest(".field") || input.parentElement;
  let err = wrap.querySelector(".field-error");
  if (message) {
    input.setAttribute("aria-invalid", "true");
    if (!err) {
      err = document.createElement("p");
      err.className = "field-error";
      err.id = `${input.id}-error`;
      wrap.append(err);
      const ids = (input.getAttribute("aria-describedby") || "").split(" ").filter(Boolean);
      if (!ids.includes(err.id)) input.setAttribute("aria-describedby", [...ids, err.id].join(" "));
    }
    err.textContent = message;
  } else {
    input.removeAttribute("aria-invalid");
    if (err) err.remove();
  }
}

function updateNotesCount() {
  notesCount.textContent = `${notes.value.length} / ${LIMITS.notes}`;
}

function updateRemain() {
  const left = remainingSubmits();
  remainEl.textContent = `${left} of ${LIMITS.perSession} submissions left this hour in this browser.`;
  submitBtn.disabled = left <= 0;
  if (left <= 0) {
    setFormMessage("This browser has reached the demo limit for this hour. Please try again later.", "err");
  }
}

function setFormMessage(text, kind) {
  formStatus.textContent = text || "";
  formStatus.classList.toggle("is-ok", kind === "ok");
  formStatus.classList.toggle("is-err", kind === "err");
}

function employeeValue() {
  if (employeeSelect.value === "__custom__") return sanitize(employeeCustom.value, LIMITS.employee);
  return sanitize(employeeSelect.value, LIMITS.employee);
}

function validate() {
  let ok = true;
  const emp = employeeValue();
  if (employeeSelect.value === "__custom__" && emp.length < 2) {
    setFieldError(employeeCustom, "Enter a technician name (no real customer names).");
    ok = false;
  } else if (looksLikeContact(emp)) {
    setFieldError(employeeSelect.value === "__custom__" ? employeeCustom : employeeSelect,
      "Do not enter an email or phone number. Use a technician name only.");
    ok = false;
  } else {
    setFieldError(employeeCustom, "");
    setFieldError(employeeSelect, "");
  }

  const app = sanitize(appliance.value, LIMITS.appliance);
  if (app.length < 2) {
    setFieldError(appliance, "Choose an appliance type.");
    ok = false;
  } else setFieldError(appliance, "");

  const mod = sanitize(model.value, LIMITS.model);
  if (mod.length < 1) {
    setFieldError(model, "Enter a model number.");
    ok = false;
  } else if (looksLikeContact(mod)) {
    setFieldError(model, "Model numbers should not include an email or phone number.");
    ok = false;
  } else setFieldError(model, "");

  const note = sanitize(notes.value, LIMITS.notes);
  if (looksLikeContact(note)) {
    setFieldError(notes, "Do not include emails, phone numbers, or customer last names in the notes.");
    ok = false;
  } else setFieldError(notes, "");

  if (status.value === "completed" && !completedOn.value) {
    setFieldError(completedOn, "Completed jobs need a completion date.");
    ok = false;
  } else setFieldError(completedOn, "");

  return ok;
}

async function submitJob(e) {
  e.preventDefault();
  setFormMessage("", "");
  if (!validate()) {
    const first = form.querySelector("[aria-invalid='true']");
    if (first) first.focus();
    return;
  }
  if (remainingSubmits() <= 0) {
    setFormMessage("This browser has reached the demo limit for this hour. Please try again later.", "err");
    return;
  }

  const payload = {
    employee: employeeValue(),
    appliance_type: sanitize(appliance.value, LIMITS.appliance),
    model_number: sanitize(model.value, LIMITS.model),
    notes: sanitize(notes.value, LIMITS.notes),
    status: status.value,
    completed_on: status.value === "completed" ? completedOn.value : null,
    session_id: sessionId,
    is_seed: false,
  };

  submitBtn.disabled = true;
  const { data, error } = await db.from("repair_jobs").insert(payload).select().single();
  submitBtn.disabled = remainingSubmits() <= 0;
  if (error) {
    setFormMessage(friendlyError(error), "err");
    return;
  }
  recordLocalSubmit();
  updateRemain();
  setFormMessage(
    payload.status === "completed"
      ? "Job recorded as completed. It should appear on the public slideshow right away, including in other open tabs."
      : "Job saved as In Progress. Mark it Completed when the work is finished to push it to the public board.",
    "ok",
  );
  form.reset();
  employeeCustom.hidden = true;
  employeeCustom.required = false;
  completedOn.value = "";
  status.value = "in_progress";
  toggleCompletedDate();
  updateNotesCount();
  if (data) upsertListRow(data);
}

function badge(status) {
  const span = document.createElement("span");
  span.className = "badge " + (status === "completed" ? "badge-done" : "badge-progress");
  span.textContent = statusLabel(status);
  return span;
}

function rowEl(job) {
  const li = document.createElement("li");
  li.className = "job-row";
  li.dataset.id = job.id;

  const top = document.createElement("div");
  top.className = "job-row-top";
  const title = document.createElement("strong");
  title.textContent = `${job.appliance_type} · ${job.model_number}`;
  top.append(title, badge(job.status));

  const meta = document.createElement("p");
  meta.className = "meta";
  const when = job.status === "completed"
    ? `Completed ${formatDate(job.completed_on)}`
    : "In progress";
  meta.textContent = `${job.employee} — ${when}`;

  const note = document.createElement("p");
  note.className = "meta";
  note.textContent = excerpt(job.notes, 120) || "No notes.";

  const actions = document.createElement("div");
  actions.className = "status-actions";
  if (job.status !== "completed") {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.textContent = "Mark completed";
    btn.addEventListener("click", () => markCompleted(job, btn));
    actions.append(btn);
  } else {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.textContent = "Reopen as in progress";
    btn.addEventListener("click", () => markInProgress(job, btn));
    actions.append(btn);
  }

  li.append(top, meta, note, actions);
  return li;
}

function upsertListRow(job) {
  const existing = listEl.querySelector(`[data-id="${job.id}"]`);
  const next = rowEl(job);
  if (existing) existing.replaceWith(next);
  else listEl.prepend(next);
  listEmpty.hidden = listEl.children.length > 0;
}

async function markCompleted(job, btn) {
  btn.disabled = true;
  const { data, error } = await db
    .from("repair_jobs")
    .update({ status: "completed", completed_on: todayISO() })
    .eq("id", job.id)
    .select()
    .single();
  btn.disabled = false;
  if (error) {
    listLive.textContent = friendlyError(error);
    return;
  }
  listLive.textContent = `${job.appliance_type} marked completed and sent to the public slideshow.`;
  if (data) upsertListRow(data);
}

async function markInProgress(job, btn) {
  btn.disabled = true;
  const { data, error } = await db
    .from("repair_jobs")
    .update({ status: "in_progress" })
    .eq("id", job.id)
    .select()
    .single();
  btn.disabled = false;
  if (error) {
    listLive.textContent = friendlyError(error);
    return;
  }
  listLive.textContent = `${job.appliance_type} moved back to In Progress.`;
  if (data) upsertListRow(data);
}

async function loadList() {
  const { data, error } = await db
    .from("repair_jobs")
    .select("id, employee, appliance_type, model_number, notes, completed_on, status, created_at")
    .order("created_at", { ascending: false })
    .limit(20);
  if (error) {
    listEmpty.hidden = false;
    listEmpty.textContent = "Could not load recent jobs.";
    return;
  }
  listEl.replaceChildren(...(data || []).map(rowEl));
  listEmpty.hidden = listEl.children.length > 0;
}

function subscribe() {
  db.channel("repair-jobs-admin")
    .on(
      "postgres_changes",
      { event: "*", schema: "public", table: "repair_jobs" },
      (payload) => {
        if (payload.new) upsertListRow(payload.new);
      },
    )
    .subscribe();
}

fillSelects();
completedOn.max = todayISO();
toggleCompletedDate();
updateNotesCount();
updateRemain();

employeeSelect.addEventListener("change", toggleCustomEmployee);
status.addEventListener("change", toggleCompletedDate);
notes.addEventListener("input", updateNotesCount);
form.addEventListener("submit", submitJob);

loadList();
subscribe();
