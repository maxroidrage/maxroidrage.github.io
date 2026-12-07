import {
  bookingTag,
  createDb,
  loadJobs,
  loadForecastDays,
  formatDay,
  formatStamp,
  weatherText,
  badgeLabel,
  badgeClass,
  roundOrDash,
  escapeHtml,
} from "./shared.js";

const db = createDb();
const list = document.getElementById("job-list");
const strip = document.getElementById("week-strip");
const note = document.getElementById("forecast-note");
const live = document.getElementById("schedule-live");

function jobBadgeClass(job) {
  if (job.dispatch_status === "approved") return "is-approved";
  return `badge-${job.badge || "pending"}`;
}

function renderJobs(jobs) {
  if (!list) return;
  if (!jobs.length) {
    list.innerHTML = '<li class="empty-state">No jobs are on the schedule right now.</li>';
    return;
  }
  list.innerHTML = jobs.map((job) => {
    const approved = job.dispatch_status === "approved";
    const dateHtml = approved
      ? `<span class="was">Was ${escapeHtml(formatDay(job.approved_original_date))}</span><strong>${escapeHtml(formatDay(job.scheduled_date))}</strong>${escapeHtml(job.slot_time)}`
      : `<strong>${escapeHtml(formatDay(job.scheduled_date))}</strong>${escapeHtml(job.slot_time)}`;
    let noteText = "";
    if (approved) {
      noteText = "Moved by the dispatcher to a better-weather day.";
    } else if (job.dispatch_status === "flagged") {
      noteText = job.proposed_new_date
        ? `Proposed new date: ${formatDay(job.proposed_new_date)}.`
        : "No Go day in the next seven days yet.";
    } else if (job.badge === "watch") {
      noteText = "Stays on the calendar; the crew keeps an eye on it.";
    }
    const windNote = job.wind_sensitive ? " · wind-sensitive" : "";
    return `
      <li class="job ${jobBadgeClass(job)}">
        <div class="job-date">${dateHtml}</div>
        <div>
          <h3>${escapeHtml(job.service)}</h3>
          <p class="job-sub">${escapeHtml(job.customer_label)} · ${escapeHtml(job.job_code)}${windNote}${bookingTag(job)}</p>
        </div>
        <dl class="job-weather">
          <div><dt>Forecast</dt><dd>${escapeHtml(weatherText(job.weather_code))}</dd></div>
          <div><dt>Rain</dt><dd>${escapeHtml(roundOrDash(job.rain_probability, "%"))}</dd></div>
          <div><dt>Wind</dt><dd>${escapeHtml(roundOrDash(job.wind_mph, " mph"))}</dd></div>
          <div><dt>High</dt><dd>${escapeHtml(roundOrDash(job.temp_high_f, "°F"))}</dd></div>
        </dl>
        <div class="job-status">
          <span class="badge ${badgeClass(job)}">${escapeHtml(badgeLabel(job))}</span>
          ${noteText ? `<p class="job-note">${escapeHtml(noteText)}</p>` : ""}
        </div>
      </li>`;
  }).join("");
}

function dayBadge(day) {
  const rain = day.rain_probability ?? 0;
  if (rain >= 60) return ["reschedule", "Rain risk"];
  if (rain >= 40) return ["watch", "Watch"];
  return ["go", "Dry"];
}

function renderStrip(days) {
  if (!strip) return;
  strip.innerHTML = days.slice(0, 7).map((d) => {
    const [cls, label] = dayBadge(d);
    return `
      <li class="week-day">
        <strong>${escapeHtml(formatDay(d.forecast_date))}</strong>
        <span class="wx">${escapeHtml(weatherText(d.weather_code))}</span>
        <span class="wx">${escapeHtml(roundOrDash(d.rain_probability, "%"))} rain · ${escapeHtml(roundOrDash(d.wind_mph, " mph"))}</span>
        <span class="badge badge-${cls}">${label}</span>
      </li>`;
  }).join("");
}

async function refresh(announce) {
  try {
    const [jobs, days] = await Promise.all([loadJobs(db), loadForecastDays(db)]);
    renderJobs(jobs);
    renderStrip(days);
    const latest = days.map((d) => d.fetched_at).filter(Boolean).sort().pop();
    if (note) {
      note.textContent = latest
        ? `Daily forecast for the Durham, NC service area from Open-Meteo, last checked ${formatStamp(latest)}. The seven-day strip uses rain chance only; job badges also consider wind for wind-sensitive services.`
        : "Forecast not loaded yet.";
    }
    if (announce && live) live.textContent = "The schedule was updated.";
  } catch (err) {
    if (note) note.textContent = "The schedule could not be loaded right now.";
  }
}

await refresh(false);
db.channel("greenline-schedule")
  .on("postgres_changes", { event: "*", schema: "public", table: "greenline_jobs" }, () => refresh(true))
  .on("postgres_changes", { event: "*", schema: "public", table: "greenline_forecast_days" }, () => refresh(true))
  .subscribe();
