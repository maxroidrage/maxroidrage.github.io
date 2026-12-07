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
