import {
  loadForecastDays,
  bookingTag,
  createDb,
  loadJobs,
  formatDay,
  formatStamp,
  weatherText,
  roundOrDash,
  escapeHtml,
} from "./shared.js";

const db = createDb();
const flaggedList = document.getElementById("flagged-list");
const approvedList = document.getElementById("approved-list");
const bookingsList = document.getElementById("bookings-list");
const message = document.getElementById("dispatch-message");

function setLog(step, state, meta, flag) {
  const el = document.querySelector(`.auto-step[data-step="${step}"]`);
  if (!el) return;
  el.classList.remove("is-ready", "is-done", "is-skipped");
  if (state) el.classList.add(state);
  const metaEl = document.getElementById(`log-${step}-meta`);
  const flagEl = document.getElementById(`log-${step}-flag`);
  if (metaEl && meta) metaEl.textContent = meta;
  if (flagEl && flag) flagEl.textContent = flag;
}

function weatherLine(job) {
  return `${weatherText(job.weather_code)}, ${roundOrDash(job.rain_probability, "%")} rain, wind up to ${roundOrDash(job.wind_mph, " mph")}`;
}


// Dispatcher-chosen dates, kept across live refreshes (job_code -> YYYY-MM-DD).
const chosenDates = {};
let forecastDays = [];
let currentJobs = [];

function nyToday() {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" }).format(new Date());
}
function addDaysIso(iso, n) {
  return new Date(Date.parse(iso + "T12:00:00Z") + n * 86400000).toISOString().slice(0, 10);
}
function pickerMin() {
  return addDaysIso(nyToday(), 1);
}
function pickerMax() {
  const d = new Date(nyToday() + "T12:00:00Z");
  d.setUTCFullYear(d.getUTCFullYear() + 1);
  return d.toISOString().slice(0, 10);
}
function dayWithYear(iso) {
  if (!iso) return "";
  return iso.slice(0, 4) === nyToday().slice(0, 4) ? formatDay(iso) : formatDay(iso, {}, true);
}
function badgeForDay(day, wind) {
  if (!day || (day.rain_probability == null && day.wind_mph == null)) return "pending";
  const rain = Number(day.rain_probability ?? 0);
  const windMph = Number(day.wind_mph ?? 0);
  if (rain >= 60) return "reschedule";
  if (wind && windMph > 25) return "reschedule";
  if (rain >= 40) return "watch";
  if (wind && windMph >= 20) return "watch";
  return "go";
}
function forecastForChosen(job) {
  const chosen = chosenDates[job.job_code] ?? job.proposed_new_date ?? "";
  if (!chosen) return "Pick a new date.";
  if (chosen === job.scheduled_date) return "That’s the current date. Pick a different day.";
  const day = forecastDays.find((d) => d.forecast_date === chosen);
  if (!day) return `${dayWithYear(chosen)}: forecast not available yet. It will be checked once the date is within the 16-day forecast.`;
  const b = badgeForDay(day, job.wind_sensitive);
  const label = b === "go" ? "Go" : b === "watch" ? "Watch" : b === "reschedule" ? "Reschedule" : "Pending forecast";
  return `Forecast for ${dayWithYear(chosen)}: ${weatherLine(day)} · ${label}${job.proposed_new_date && chosen === job.proposed_new_date ? " (suggested clear day)" : ""}`;
}

function renderFlagged(jobs) {
  const flagged = jobs.filter((j) => j.dispatch_status === "flagged");
  if (!flagged.length) {
    flaggedList.innerHTML = '<p class="empty-state">No jobs are flagged right now.</p>';
    return;
  }
  flaggedList.innerHTML = flagged.map((job) => `
    <article class="flag-card" data-job-id="${escapeHtml(job.id || job.job_code)}">
      <div class="flag-top">
        <div>
          <h3>${escapeHtml(job.service)} · ${escapeHtml(job.customer_label)}${bookingTag(job)}</h3>
          <p class="admin-meta">${escapeHtml(job.job_code)} · ${escapeHtml(dayWithYear(job.scheduled_date))} · ${escapeHtml(job.slot_time || "")}${job.area_label ? ` · ${escapeHtml(job.area_label)}` : ""}${job.wind_sensitive ? " · wind-sensitive service" : ""}</p>
        </div>
        <span class="badge badge-reschedule">Reschedule</span>
      </div>
      <p class="admin-meta">Forecast for ${escapeHtml(formatDay(job.scheduled_date))}: ${escapeHtml(weatherLine(job))}</p>
      <div class="move">
        <div><span>Scheduled</span><strong>${escapeHtml(formatDay(job.scheduled_date))}</strong></div>
        <span class="arrow" aria-hidden="true">→</span>
        <div><span>Proposed</span><strong>${job.proposed_new_date ? escapeHtml(formatDay(job.proposed_new_date)) : "None in 7 days"}</strong></div>
      </div>
      ${job.proposed_summary ? `<p class="admin-meta">Proposed day: ${escapeHtml(job.proposed_summary)}</p>` : ""}
      <div class="resched-picker">
        <label for="new-date-${escapeHtml(job.job_code)}">New date (pick any date from tomorrow, up to 12 months ahead)</label>
        <input class="date-input" type="date" id="new-date-${escapeHtml(job.job_code)}" data-date-for="${escapeHtml(job.job_code)}"
          min="${escapeHtml(pickerMin())}" max="${escapeHtml(pickerMax())}" value="${escapeHtml(chosenDates[job.job_code] ?? job.proposed_new_date ?? "")}" />
        <p class="resched-forecast" data-forecast-for="${escapeHtml(job.job_code)}">${forecastForChosen(job)}</p>
      </div>
      <div class="admin-actions resched-actions">
        <button type="button" class="btn btn-primary" data-approve="${escapeHtml(job.job_code)}">Approve reschedule</button>
      </div>
    </article>`).join("");
}

function renderApproved(jobs) {
  const approved = jobs.filter((j) => j.dispatch_status === "approved");
  if (!approved.length) {
    approvedList.innerHTML = '<p class="empty-state">No approved reschedules yet today.</p>';
    return;
  }
  approvedList.innerHTML = approved.map((job) => `
    <article class="flag-card is-approved" data-job-id="${escapeHtml(job.id || job.job_code)}">
      <div class="flag-top">
        <div>
          <h3>${escapeHtml(job.service)} · ${escapeHtml(job.customer_label)}${bookingTag(job)}</h3>
          <p class="admin-meta">${escapeHtml(job.job_code)} · approved ${escapeHtml(formatStamp(job.approved_at))}</p>
        </div>
        <span class="badge badge-${job.badge || "pending"}">${escapeHtml(badgeTextPlain(job.badge))}</span>
      </div>
      <div class="move">
        <div><span>Was</span><strong>${escapeHtml(formatDay(job.approved_original_date))}</strong></div>
        <span class="arrow" aria-hidden="true">→</span>
        <div><span>Now</span><strong>${escapeHtml(formatDay(job.approved_new_date))}</strong></div>
      </div>
    </article>`).join("");
}

function renderBookings(jobs) {
  if (!bookingsList) return;
  const bookings = jobs.filter((j) => j.source === "booking");
  if (!bookings.length) {
    bookingsList.innerHTML = '<p class="empty-state">No online bookings yet. Try the Book a service page.</p>';
    return;
  }
  bookingsList.innerHTML = bookings.map((job) => {
    const status = `<span class="badge badge-${job.badge || "pending"}">${escapeHtml(badgeTextPlain(job.badge))}</span>`;
    return `
    <article class="flag-card booking-card" data-job-id="${escapeHtml(job.id || job.job_code)}">
      <div class="flag-top">
        <div>
          <h3>${escapeHtml(job.service)} · ${escapeHtml(job.customer_label)}${bookingTag(job)}</h3>
          <p class="admin-meta">${escapeHtml(job.job_code)}${job.area_label ? ` · ${escapeHtml(job.area_label)}` : ""}${job.wind_sensitive ? " · wind-sensitive service" : ""}</p>
        </div>
        ${status}
      </div>
      <p class="admin-meta">${escapeHtml(dayWithYear(job.scheduled_date))} · ${escapeHtml(job.slot_time)} · ${job.badge === "pending" ? "Forecast not available yet. We’ll check the weather as your date gets closer." : `Forecast: ${escapeHtml(weatherLine(job))}`}</p>
    </article>`;
  }).join("");
}

function badgeTextPlain(b) {
  if (b === "go") return "Go";
  if (b === "watch") return "Watch";
  if (b === "reschedule") return "Reschedule";
  return "Pending forecast";
}

async function updateLog(jobs) {
  const latest = jobs.map((j) => j.forecast_checked_at).filter(Boolean).sort().pop();
  const flagged = jobs.filter((j) => j.dispatch_status === "flagged").length;
  const approved = jobs
    .filter((j) => j.dispatch_status === "approved")
    .sort((a, b) => String(b.approved_at).localeCompare(String(a.approved_at)));

  setLog(1, latest ? "is-done" : "", latest ? `Forecast from Open-Meteo checked ${formatStamp(latest)}. ${flagged} ${flagged === 1 ? "job is" : "jobs are"} flagged now.` : "", latest ? "Checked" : "Waiting");

  if (!approved.length) {
    setLog(2, "", "No approval yet today.", "Waiting");
    setLog(3, "", "A row is added only after an approval.", "Waiting");
    setLog(4, "", "Once the sheet row lands, the Zap emails the notice to the stand-in inbox. This log cannot confirm delivery.", "Waiting");
    return null;
  }
  const job = approved[0];
  setLog(2, "is-done", `${job.job_code} (${job.service}, ${job.customer_label}) approved ${formatStamp(job.approved_at)}: ${formatDay(job.approved_original_date)} → ${formatDay(job.approved_new_date)}.`, "Approved");
  return job.job_code;
}

let pollToken = 0;
async function pollNotice(jobCode) {
  const token = ++pollToken;
  for (let i = 0; i < 10; i += 1) {
    const { data, error } = await db.rpc("get_greenline_notice_status", { p_job_code: jobCode });
    if (token !== pollToken) return;
    if (!error && data && data.ok) {
      const s = data.sheet_status;
      if (s === "sent") {
        const when = data.sheet_logged_at ? ` at ${formatStamp(data.sheet_logged_at)}` : "";
        setLog(3, "is-done", `Logged to the Greenline Reschedule Notices sheet${when}.`, "Logged to sheet");
        setLog(4, "is-ready", "Handed to Zapier once the sheet row lands. This log cannot confirm that the email was delivered.", "Handed to Zapier");
        return;
      }
      if (s === "skipped") {
        setLog(3, "is-skipped", "Skipped because the hourly cap of five reschedule notices was reached.", "Skipped");
        setLog(4, "is-skipped", "No notice was handed to Zapier.", "Not sent");
        return;
      }
      if (s === "failed") {
        setLog(3, "is-skipped", "The sheet hook did not confirm a row for this notice.", "Failed");
        setLog(4, "is-skipped", "No notice was handed to Zapier.", "Not sent");
        return;
      }
      if (s === "queued") {
        setLog(3, "is-ready", "The sheet hook is queued. Waiting for the Apps Script response.", "Queued");
        setLog(4, "", "The notice is handed to Zapier only after the sheet row lands.", "Waiting");
      }
    }
    await new Promise((r) => setTimeout(r, 1500));
  }
}

async function refresh() {
  try {
    const [jobs, days] = await Promise.all([loadJobs(db), loadForecastDays(db)]);
    forecastDays = days;
    currentJobs = jobs;
    renderFlagged(jobs);
    renderApproved(jobs);
    renderBookings(jobs);
    const code = await updateLog(jobs);
    if (code) pollNotice(code);
  } catch (err) {
    flaggedList.innerHTML = '<p class="empty-state">The dispatcher board could not be loaded right now.</p>';
  }
}

function approveErrorText(code, reason) {
  return {
    already_approved: `${code} was already approved.`,
    not_flagged: `${code} is not flagged right now.`,
    rate_limited: "Too many approvals in the last hour. Try again later.",
    date_not_future: "Pick a new date from tomorrow onward.",
    date_too_far: "Pick a new date within the next 12 months.",
    same_date: "That’s the current date. Pick a different day.",
    day_full: "That day already has the maximum number of online bookings. Pick another day.",
    no_proposed_date: "Pick a new date for this job.",
  }[reason] || "The reschedule could not be approved right now.";
}

// Remember the dispatcher's chosen date and update the forecast line in place.
flaggedList.addEventListener("input", (event) => {
  const input = event.target.closest("input[data-date-for]");
  if (!input) return;
  const code = input.getAttribute("data-date-for");
  chosenDates[code] = input.value;
  const line = flaggedList.querySelector(`[data-forecast-for="${CSS.escape(code)}"]`);
  const job = currentJobs.find((j) => j.job_code === code);
  if (line && job) line.textContent = forecastForChosen(job);
});

flaggedList.addEventListener("click", async (event) => {
  const btn = event.target.closest("button[data-approve]");
  if (!btn) return;
  const code = btn.getAttribute("data-approve");
  const input = flaggedList.querySelector(`input[data-date-for="${CSS.escape(code)}"]`);
  const newDate = input ? input.value : "";
  if (!newDate) {
    message.className = "form-message is-error";
    message.textContent = `Pick a new date for ${code}.`;
    return;
  }
  btn.disabled = true;
  message.className = "form-message";
  message.textContent = `Approving ${code}…`;
  const { data, error } = await db.rpc("approve_greenline_reschedule", { p_job_code: code, p_new_date: newDate });
  if (error || !data || !data.ok) {
    message.className = "form-message is-error";
    message.textContent = approveErrorText(code, data && data.error);
    btn.disabled = false;
    return;
  }
  delete chosenDates[code];
  message.className = "form-message is-ok";
  message.textContent = `${code} moved from ${dayWithYear(data.original_date)} to ${dayWithYear(data.new_date)}. Checking the sheet log…`;
  await refresh();
});

await refresh();
db.channel("greenline-dispatch")
  .on("postgres_changes", { event: "*", schema: "public", table: "greenline_jobs" }, refresh)
  .on("postgres_changes", { event: "*", schema: "public", table: "greenline_forecast_days" }, refresh)
  .subscribe();
