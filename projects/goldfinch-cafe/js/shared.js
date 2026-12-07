import { createClient } from "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.120.0/+esm";
import { SUPABASE_URL, SUPABASE_KEY } from "./config.js";

export const CATEGORIES = [
  { value: "starter", label: "Starter" },
  { value: "main", label: "Main" },
  { value: "dessert", label: "Dessert" },
  { value: "drink", label: "Drink" },
];

export const TAGS = [
  { value: "V", label: "Vegetarian" },
  { value: "VG", label: "Vegan" },
  { value: "GF", label: "Gluten-free" },
  { value: "spicy", label: "Spicy" },
];

export const STATUSES = [
  { value: "draft", label: "Draft" },
  { value: "published", label: "Published" },
  { value: "sold_out", label: "Sold out" },
];

export const LIMITS = {
  name: 80,
  description: 280,
  perSession: 5,
  windowMs: 60 * 60 * 1000,
};

const SESSION_KEY = "gf-specials-session";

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

export function todayISO() {
  return new Date().toLocaleDateString("en-CA", { timeZone: "America/Chicago" });
}

export function formatDate(iso) {
  if (!iso) return "";
  const [y, m, d] = String(iso).slice(0, 10).split("-").map(Number);
  if (!y || !m || !d) return String(iso);
  return new Date(y, m - 1, d).toLocaleDateString("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
  });
}

export function formatPrice(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return "";
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: n % 1 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  }).format(n);
}

export function categoryLabel(value) {
  const found = CATEGORIES.find((c) => c.value === value);
  return found ? found.label : value || "";
}

export function statusLabel(value) {
  const found = STATUSES.find((s) => s.value === value);
  return found ? found.label : value || "";
}

export function tagLabel(value) {
  const found = TAGS.find((t) => t.value === value);
  return found ? found.label : value;
}

export function weekRangeISO(iso) {
  const [y, m, d] = String(iso).slice(0, 10).split("-").map(Number);
  const date = new Date(y, m - 1, d);
  const day = date.getDay(); // 0 Sun
  const mondayOffset = day === 0 ? -6 : 1 - day;
  const start = new Date(date);
  start.setDate(date.getDate() + mondayOffset);
  const end = new Date(start);
  end.setDate(start.getDate() + 6);
  const toISO = (dt) => {
    const yy = dt.getFullYear();
    const mm = String(dt.getMonth() + 1).padStart(2, "0");
    const dd = String(dt.getDate()).padStart(2, "0");
    return `${yy}-${mm}-${dd}`;
  };
  return { start: toISO(start), end: toISO(end) };
}

export function friendlyError(error) {
  const msg = String((error && error.message) || error || "Something went wrong.");
  if (/Missing session/i.test(msg)) return "Missing session. Refresh the page and try again.";
  if (/Too many submissions/i.test(msg)) return "Too many submissions from this browser in the last hour. Please try again later.";
  if (/hourly limit/i.test(msg)) return "The demo specials board is at its hourly limit. Please try again later.";
  if (/Only the special status/i.test(msg)) return "Only the special status can be updated.";
  return "Could not save that. Check the fields and try again.";
}
