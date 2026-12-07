import { EVENT, TICKET_TYPES } from "./config.js";
import {
  createDb,
  getSessionId,
  sanitize,
  looksLikeContact,
  ticketTypeLabel,
  ticketUrl,
  eventDateLabel,
  pollSendStatus,
  friendlyError,
  remainingFor,
  totalRemaining,
  totalCapacity,
} from "./shared.js";

const db = createDb();
const form = document.getElementById("register-form");
const message = document.getElementById("form-message");
const submitBtn = document.getElementById("register-submit");
const dateEl = document.getElementById("event-date-label");
if (dateEl) dateEl.textContent = eventDateLabel();

function setFieldError(id, text) {
  const el = document.getElementById(id);
  const input = document.getElementById(id.replace("-error", ""));
  if (el) el.textContent = text || "";
  if (input) {
    if (text) input.setAttribute("aria-invalid", "true");
    else input.removeAttribute("aria-invalid");
  }
}

function renderSeats(stats) {
  const totalEl = document.getElementById("seats-total");
  const totalNote = document.getElementById("seats-total-note");
  const live = document.getElementById("seats-live");
  if (!stats) return;
  const remaining = totalRemaining(stats);
  const cap = totalCapacity(stats);
  if (totalEl) totalEl.textContent = String(remaining);
  if (totalNote) totalNote.textContent = `${remaining} of ${cap} still open`;
  for (const type of ["general", "vip", "volunteer"]) {
    const node = document.getElementById(`seats-${type}`);
    const card = node && node.closest(".seats-card");
    const left = remainingFor(stats, type);
    if (node) node.textContent = String(left);
    if (card) card.classList.toggle("is-sold", left <= 0);
    const radio = form && form.querySelector(`input[name="ticket_type"][value="${type}"]`);
    if (radio) {
      radio.disabled = left <= 0;
      if (left <= 0 && radio.checked) radio.checked = false;
    }
  }
  if (live) {
    live.textContent = `${remaining} seats remaining of ${cap}.`;
  }
}

async function loadStats() {
  const { data, error } = await db
    .from("event_stats")
    .select("*")
    .eq("event_id", EVENT.id)
    .maybeSingle();
  if (error) {
    console.warn(error);
    return;
  }
  renderSeats(data);
}

function setStep(num, state, meta, flag) {
  const el = document.querySelector(`.auto-step[data-step="${num}"]`);
  if (!el) return;
  el.classList.remove("is-ready", "is-done", "is-skipped");
  if (state) el.classList.add(state);
  const metaEl = el.querySelector(".step-meta");
  const flagEl = el.querySelector(".step-flag");
  if (metaEl) metaEl.textContent = meta || el.getAttribute("data-idle-meta") || "";
  if (flagEl) flagEl.textContent = flag || "Waiting";
}

function markIssued(ticket) {
  setStep(1, "is-done", `${ticket.display_name} registered for a ${ticketTypeLabel(ticket.ticket_type)} ticket.`, "Done");
  setStep(2, "is-done", `Ticket ${ticket.ticket_number} was issued with a QR code.`, "Ticket issued");
  setStep(3, "is-ready", document.querySelector('.auto-step[data-step="3"]').getAttribute("data-idle-meta"), "Waiting");
  setStep(4, "is-ready", document.querySelector('.auto-step[data-step="4"]').getAttribute("data-idle-meta"), "Waiting");
}

function validate() {
  let firstInvalid = null;
  const name = sanitize(form.display_name.value, 40);
  const interest = sanitize(form.interest.value, 80);
  const typeInput = form.querySelector('input[name="ticket_type"]:checked');
  setFieldError("display_name-error", "");
  setFieldError("ticket_type-error", "");
  setFieldError("interest-error", "");

  if (name.length < 2) {
    setFieldError("display_name-error", "Please enter a first name or nickname (at least 2 characters).");
    firstInvalid = firstInvalid || form.display_name;
  } else if (looksLikeContact(name)) {
    setFieldError("display_name-error", "Please do not enter an email address or phone number.");
    firstInvalid = firstInvalid || form.display_name;
  }
  if (!typeInput) {
    const err = document.getElementById("ticket_type-error");
    if (err) err.textContent = "Choose a ticket type.";
    firstInvalid = firstInvalid || form.querySelector('input[name="ticket_type"]');
  }
  if (interest && looksLikeContact(interest)) {
    setFieldError("interest-error", "Please do not enter an email address or phone number.");
    firstInvalid = firstInvalid || form.interest;
  }
  return { ok: !firstInvalid, firstInvalid, name, interest, type: typeInput && typeInput.value };
}

form.addEventListener("input", (event) => {
  const target = event.target;
  if (target && target.id && target.getAttribute("aria-invalid") === "true") {
    setFieldError(`${target.id}-error`, "");
  }
});

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  const result = validate();
  if (!result.ok) {
    if (message) {
      message.className = "form-message is-error";
      message.textContent = "Please fix the highlighted fields and try again.";
    }
    if (result.firstInvalid) result.firstInvalid.focus();
    return;
  }
  submitBtn.disabled = true;
  if (message) {
    message.className = "form-message";
    message.textContent = "Issuing your ticket…";
  }
  const { data, error } = await db.rpc("register_for_event", {
    p_display_name: result.name,
    p_ticket_type: result.type,
    p_interest: result.interest,
    p_session_id: getSessionId(),
  });
  submitBtn.disabled = false;
  if (error || !data || !data.ok) {
    if (message) {
      message.className = "form-message is-error";
      message.textContent = friendlyError(error || (data && data.message) || "Could not register.");
    }
    return;
  }
  markIssued(data);
  if (message) {
    message.className = "form-message is-ok";
    message.textContent = `You're in. Ticket ${data.ticket_number} is ready. Checking the sheet log…`;
  }
  try { sessionStorage.setItem("clf_last_ticket", data.ticket_token); } catch (_) {}
  await pollSendStatus(db, data.ticket_token, { attempts: 6, delayMs: 1000 });
  window.location.href = ticketUrl(data.ticket_token);
});

await loadStats();

db.channel("copperline-event-stats")
  .on(
    "postgres_changes",
    { event: "*", schema: "public", table: "event_stats", filter: "event_id=eq.copperline-2027" },
    (payload) => {
      if (payload.new) renderSeats(payload.new);
    }
  )
  .subscribe();

// Returning visitors: show the real sheet outcome for the ticket this browser last registered.
(async () => {
  let lastToken = "";
  try { lastToken = sessionStorage.getItem("clf_last_ticket") || ""; } catch (_) {}
  if (!lastToken) return;
  const { data, error } = await db.rpc("get_event_ticket", { p_token: lastToken });
  if (error || !data || !data.ok) return;
  markIssued(data);
  await pollSendStatus(db, lastToken, { attempts: 3, delayMs: 1500 });
})();

