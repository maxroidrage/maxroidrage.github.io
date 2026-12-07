import { createClient } from "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.120.0/+esm";
import { SUPABASE_URL, SUPABASE_KEY } from "./config.js";

export const TECHS = ["Priya Shah", "Maya Chen", "Luis Ortega", "Calvin Brooks"];

export const APPLIANCES = [
  "Refrigerator",
  "Freezer",
  "Washer",
  "Dryer",
  "Gas range",
  "Electric range",
  "Oven",
  "Cooktop",
  "Dishwasher",
  "Microwave",
  "Wine cooler",
  "Ice maker",
];

export const LIMITS = {
  employee: 60,
  appliance: 60,
  model: 40,
  notes: 500,
  perSession: 5,
  windowMs: 60 * 60 * 1000,
};

const SESSION_KEY = "ww-repair-session";
const SUBMIT_KEY = "ww-repair-submissions";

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
  // Long digit runs look like phone numbers — this demo does not collect them.
  if (s.replace(/\D/g, "").length >= 10) return true;
  return false;
}

export function formatDate(iso) {
  if (!iso) return "";
  const [y, m, d] = String(iso).slice(0, 10).split("-").map(Number);
  if (!y || !m || !d) return String(iso);
  return new Date(y, m - 1, d).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

export function excerpt(notes, n = 160) {
  const t = String(notes || "").trim();
  if (t.length <= n) return t;
  return t.slice(0, n).replace(/\s+\S*$/, "") + "…";
}

export function prefersReducedMotion() {
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

function recentSubmits() {
  const now = Date.now();
  try {
    return JSON.parse(localStorage.getItem(SUBMIT_KEY) || "[]")
      .filter((t) => typeof t === "number" && now - t < LIMITS.windowMs);
  } catch {
    return [];
  }
}

export function remainingSubmits() {
  return Math.max(0, LIMITS.perSession - recentSubmits().length);
}

export function recordLocalSubmit() {
  const next = recentSubmits();
  next.push(Date.now());
  localStorage.setItem(SUBMIT_KEY, JSON.stringify(next));
}

export function statusLabel(status) {
  return status === "completed" ? "Completed" : "In Progress";
}

export function friendlyError(err) {
  const msg = (err && (err.message || err.error_description)) || "Something went wrong.";
  if (/too many submissions/i.test(msg) || /hourly limit/i.test(msg)) return msg;
  if (/missing session/i.test(msg)) return msg;
  if (/rate/i.test(msg) || err?.code === "P0001") return msg;
  if (/network/i.test(msg) || /failed to fetch/i.test(msg)) {
    return "Could not reach the job board. Check your connection and try again.";
  }
  return msg;
}
