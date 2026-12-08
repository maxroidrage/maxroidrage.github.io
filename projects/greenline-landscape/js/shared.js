import { createClient } from "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.120.0/+esm";
import { SUPABASE_URL, SUPABASE_KEY } from "./config.js";

export function createDb() {
  return createClient(SUPABASE_URL, SUPABASE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

// Parse a YYYY-MM-DD date as a calendar date (no timezone shift).
export function parseDate(iso) {
  if (!iso) return null;
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d, 12));
}

export function formatDay(iso, opts = {}, withYear = false) {
  const d = parseDate(iso);
  if (!d) return "";
  return d.toLocaleDateString("en-US", { timeZone: "UTC", weekday: "short", month: "short", day: "numeric", ...(withYear ? { year: "numeric" } : {}), ...opts });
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

export function weatherText(code) {
  if (code === null || code === undefined) return "Forecast";
  if (code === 0) return "Clear";
  if (code === 1) return "Mostly clear";
  if (code === 2) return "Partly cloudy";
  if (code === 3) return "Overcast";
  if (code === 45 || code === 48) return "Fog";
  if ([51, 53, 55].includes(code)) return "Drizzle";
  if (code === 56 || code === 57) return "Freezing drizzle";
  if (code === 61 || code === 63) return "Rain";
  if (code === 65) return "Heavy rain";
  if (code === 66 || code === 67) return "Freezing rain";
  if ([71, 73, 75, 77].includes(code)) return "Snow";
  if (code === 80 || code === 81) return "Rain showers";
  if (code === 82) return "Heavy rain showers";
  if (code === 85 || code === 86) return "Snow showers";
  if (code === 95) return "Thunderstorms";
  if (code === 96 || code === 99) return "Thunderstorms with hail";
  return "Mixed conditions";
}

export function badgeLabel(job) {
  // The badge is always the forecast for the job's current (possibly rescheduled) date.
  if (job.badge === "go") return "Go";
  if (job.badge === "watch") return "Watch";
  if (job.badge === "reschedule") return "Reschedule";
  return "Pending forecast";
}

export function badgeClass(job) {
  return `badge-${job.badge || "pending"}`;
}

export function roundOrDash(value, suffix = "") {
  if (value === null || value === undefined || Number.isNaN(Number(value))) return "—";
  return `${Math.round(Number(value))}${suffix}`;
}

export async function loadJobs(db) {
  const { data, error } = await db
    .from("greenline_jobs")
    .select("id, job_code, customer_label, service, source, area_label, wind_sensitive, slot_offset, slot_time, sort_order, baseline_date, scheduled_date, badge, rain_probability, wind_mph, temp_high_f, temp_low_f, weather_code, forecast_summary, forecast_checked_at, proposed_new_date, proposed_summary, dispatch_status, approved_at, approved_original_date, approved_new_date")
    .order("scheduled_date", { ascending: true })
    .order("sort_order", { ascending: true });
  if (error) throw error;
  return dedupeById(data || []);
}

// One entry per job row: if the same id ever comes back twice (overlapping
// loads or Realtime events), keep the first occurrence only.
export function dedupeById(rows) {
  const seen = new Set();
  return rows.filter((row) => {
    const key = row.id ?? row.job_code;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

export async function loadForecastDays(db) {
  const { data, error } = await db
    .from("greenline_forecast_days")
    .select("forecast_date, rain_probability, wind_mph, gust_mph, temp_high_f, temp_low_f, weather_code, fetched_at")
    .order("forecast_date", { ascending: true });
  if (error) throw error;
  return data || [];
}

export function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, (c) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  }[c]));
}

export function bookingTag(job) {
  return job && job.source === "booking" ? ' <span class="job-tag">Online booking</span>' : "";
}
