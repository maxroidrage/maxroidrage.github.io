import { createClient } from "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.120.0/+esm";
import { SUPABASE_URL, SUPABASE_KEY, EVENT, TICKET_TYPES } from "./config.js";

const SESSION_KEY = "clf-register-session";

export function createDb() {
  return createClient(SUPABASE_URL, SUPABASE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

export function getSessionId() {
  let id = sessionStorage.getItem(SESSION_KEY);
  if (!id) {
    id = (crypto.randomUUID && crypto.randomUUID()) ||
      `${Date.now()}-${Math.random().toString(16).slice(2)}`;
    sessionStorage.setItem(SESSION_KEY, id);
  }
  return id;
}

export function sanitize(value, max) {
  let s = String(value ?? "")
    .replace(/[\u0000-\u001F\u007F]/g, " ")
    .replace(/<[^>]*>/g, "")
    .replace(/\s+/g, " ")
    .trim();
  if (s.length > max) s = s.slice(0, max);
  return s;
}

export function looksLikeContact(value) {
  const s = String(value ?? "");
  if (s.includes("@")) return true;
  if (s.replace(/\D/g, "").length >= 10) return true;
  return false;
}

export function ticketTypeLabel(value) {
  const found = TICKET_TYPES.find((t) => t.value === value);
  return found ? found.label : value || "";
}

export function ticketUrl(token) {
  return `ticket.html?t=${encodeURIComponent(token)}`;
}

export function formatStamp(iso) {
  if (!iso) return "";
  return new Date(iso).toLocaleString("en-US", {
    timeZone: "America/Chicago",
    weekday: "short",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  }) + " CT";
}

export function eventDateLabel() {
  const [y, m, d] = EVENT.dateISO.split("-").map(Number);
  return new Date(y, m - 1, d).toLocaleDateString("en-US", {
    weekday: "long",
    month: "long",
    day: "numeric",
    year: "numeric",
  });
}

export function friendlyError(error) {
  const msg = String((error && error.message) || error || "Something went wrong.");
  if (/Missing session/i.test(msg)) return "Missing session. Refresh the page and try again.";
  if (/Too many registrations/i.test(msg)) return "Too many registrations from this browser in the last hour. Please try again later.";
  if (/hourly registration limit/i.test(msg)) return "The demo event is at its hourly registration limit. Please try again later.";
  if (/sold out/i.test(msg)) return "That ticket type is sold out.";
  if (/do not enter an email/i.test(msg)) return "Please do not enter an email address or phone number. This is a portfolio demo.";
  if (/first name or nickname/i.test(msg)) return "Please enter a first name or nickname (at least 2 characters).";
  if (/could not be found/i.test(msg)) return "That ticket could not be found.";
  if (/ticket type/i.test(msg)) return "Choose a ticket type: general, VIP, or volunteer.";
  return msg.length < 180 ? msg : "Could not finish that. Please try again.";
}

export function remainingFor(stats, type) {
  if (!stats) return 0;
  const cap = Number(stats[`${type}_capacity`]) || 0;
  const sold = Number(stats[`${type}_sold`]) || 0;
  return Math.max(0, cap - sold);
}

export function totalRemaining(stats) {
  return remainingFor(stats, "general") + remainingFor(stats, "vip") + remainingFor(stats, "volunteer");
}

export function totalCapacity(stats) {
  if (!stats) return 0;
  return (Number(stats.general_capacity) || 0) + (Number(stats.vip_capacity) || 0) + (Number(stats.volunteer_capacity) || 0);
}


export function setAutoStep(num, state, meta, flag) {
  const el = document.querySelector(`.auto-step[data-step="${num}"]`);
  if (!el) return;
  el.classList.remove("is-ready", "is-done", "is-skipped");
  if (state) el.classList.add(state);
  const metaEl = el.querySelector(".step-meta");
  const flagEl = el.querySelector(".step-flag");
  if (metaEl) metaEl.textContent = meta || el.getAttribute("data-idle-meta") || "";
  if (flagEl) flagEl.textContent = flag || "Waiting";
}

export function applySendStatus(status) {
  const sheet = status && status.sheet_status;
  const when = status && status.sheet_logged_at ? formatStamp(status.sheet_logged_at) : "";

  if (sheet === "sent") {
    setAutoStep(3, "is-done", when ? `Logged to the Registrations sheet at ${when}.` : "Logged to the Registrations sheet.", "Logged to sheet");
    setAutoStep(
      4,
      "is-ready",
      "Handed to Zapier once the sheet row lands. This page cannot confirm that the email was delivered.",
      "Handed to Zapier"
    );
    return true;
  }
  if (sheet === "skipped") {
    setAutoStep(3, "is-skipped", "This registration was skipped because the hourly cap of five sheet rows was reached.", "Skipped");
    setAutoStep(4, "is-skipped", "No confirmation email was handed to Zapier for this ticket.", "Skipped");
    return true;
  }
  if (sheet === "failed") {
    setAutoStep(3, "is-skipped", "The sheet hook did not confirm a row for this ticket.", "Failed");
    setAutoStep(4, "is-skipped", "No confirmation email was handed to Zapier for this ticket.", "Not sent");
    return true;
  }
  if (sheet === "queued") {
    setAutoStep(3, "is-ready", "The sheet hook is queued. Waiting for the Apps Script response.", "Queued");
    setAutoStep(4, "is-ready", "The confirmation email is handed to Zapier only after the sheet row lands.", "Waiting");
    return false;
  }
  if (sheet === "not_recorded") {
    setAutoStep(3, "", "No sheet-send record exists for this ticket. It was issued before the hook was armed.", "Not recorded");
    setAutoStep(4, "", "No confirmation email was recorded for this ticket.", "Not recorded");
    return true;
  }
  if (sheet === "not_sent") {
    setAutoStep(3, "", "Seed tickets are not sent to the Registrations sheet.", "Not sent");
    setAutoStep(4, "", "No confirmation email is sent for seed tickets.", "Not sent");
    return true;
  }
  return false;
}

export async function pollSendStatus(db, token, { attempts = 8, delayMs = 1200 } = {}) {
  let last = null;
  for (let i = 0; i < attempts; i += 1) {
    const { data, error } = await db.rpc("get_registration_send_status", { p_token: token });
    if (!error && data && data.ok) {
      last = data;
      const done = applySendStatus(data);
      if (done) return data;
    }
    await new Promise((resolve) => setTimeout(resolve, delayMs));
  }
  if (last) applySendStatus(last);
  return last;
}
