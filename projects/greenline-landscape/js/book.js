import {
  createDb,
  formatDay,
  formatStamp,
  weatherText,
  roundOrDash,
  escapeHtml,
} from "./shared.js";

const db = createDb();

const form = document.getElementById("booking-form");
const serviceChoices = document.getElementById("service-choices");
const dayChoices = document.getElementById("day-choices");
const dayHint = document.getElementById("day-hint");
const forecastHeading = document.getElementById("forecast-panel-heading");
const forecastDetail = document.getElementById("forecast-detail");
const suggestionBox = document.getElementById("suggestion-box");
const suggestionChips = document.getElementById("suggestion-chips");
const bookBtn = document.getElementById("book-btn");
const message = document.getElementById("book-message");
const formSection = document.getElementById("book-form-section");
const confirmation = document.getElementById("confirmation");
const bookAnother = document.getElementById("book-another");

let options = null;
let selectedDate = null;
const TOKEN_KEY = "greenline_last_booking_token";

function getSessionId() {
  const key = "greenline_booking_session";
  try {
    let id = localStorage.getItem(key);
    if (!id) {
      id = (crypto.randomUUID ? crypto.randomUUID() : String(Date.now()) + Math.random().toString(16).slice(2)).replace(/[^a-zA-Z0-9_-]/g, "");
      localStorage.setItem(key, id);
    }
    return id;
  } catch {
    return "nostore-" + Math.random().toString(36).slice(2, 14);
  }
}

// Same thresholds as schedule.html and the database function private.greenline_badge.
function badgeFor(day, windSensitive) {
  if (!day || (day.rain_probability == null && day.wind_mph == null)) return "pending";
  const rain = Number(day.rain_probability ?? 0);
  const wind = Number(day.wind_mph ?? 0);
  if (rain >= 60) return "reschedule";
  if (windSensitive && wind > 25) return "reschedule";
  if (rain >= 40) return "watch";
  if (windSensitive && wind >= 20) return "watch";
  return "go";
}

function badgeText(b) {
  return b === "go" ? "Go" : b === "watch" ? "Watch" : b === "reschedule" ? "Reschedule" : "Pending";
}

function selectedService() {
  const el = form.querySelector('input[name="service"]:checked');
  if (!el) return null;
  return { service: el.value, wind_sensitive: el.dataset.wind === "true" };
}

function bookableDays() {
  if (!options) return [];
  return options.days.filter((d) => d.date >= options.first_date && d.date <= options.last_date);
}

function dayInfo(date) {
  return options ? options.days.find((d) => d.date === date) : null;
}

function renderServices() {
  serviceChoices.innerHTML = options.services.map((s, i) => `
    <label class="service-choice">
      <span><input type="radio" name="service" value="${escapeHtml(s.service)}" data-wind="${s.wind_sensitive ? "true" : "false"}" ${i === 0 ? "checked" : ""} /> ${escapeHtml(s.service)}</span>
      ${s.wind_sensitive ? "<small>Wind-sensitive</small>" : ""}
    </label>`).join("");
}

function renderDays() {
  const svc = selectedService();
  const wind = svc ? svc.wind_sensitive : false;
  const days = bookableDays();
  dayChoices.innerHTML = days.map((d) => {
    const b = badgeFor(d, wind);
    const full = Number(d.booked) >= Number(options.day_capacity);
    return `<button type="button" class="day-choice day-${b}" role="radio" aria-checked="${selectedDate === d.date ? "true" : "false"}" data-date="${d.date}" ${full ? "disabled" : ""}>
      <strong>${escapeHtml(formatDay(d.date))}</strong>
      <span>${escapeHtml(roundOrDash(d.rain_probability, "%"))} rain</span>
      <span>${full ? "Fully booked" : badgeText(b)}</span>
    </button>`;
  }).join("");
  if (days.length) {
    dayHint.textContent = `${formatDay(options.first_date)} to ${formatDay(options.last_date)} · badge for ${svc ? svc.service : "your service"}${wind ? " (wind-sensitive)" : ""}.`;
  }
}

function dateDiffDays(a, b) {
  return Math.round((Date.parse(a + "T12:00:00Z") - Date.parse(b + "T12:00:00Z")) / 86400000);
}

function nearestGoDays(date, wind) {
  return bookableDays()
    .filter((d) => d.date !== date && badgeFor(d, wind) === "go" && Number(d.booked) < Number(options.day_capacity))
    .map((d) => ({ d, dist: Math.abs(dateDiffDays(d.date, date)) }))
    .sort((a, b) => a.dist - b.dist || a.d.date.localeCompare(b.d.date))
    .slice(0, 3)
    .map((x) => x.d);
}

function weatherLine(day) {
  return `${weatherText(day.weather_code)}, ${roundOrDash(day.rain_probability, "%")} rain, wind up to ${roundOrDash(day.wind_mph, " mph")}, high ${roundOrDash(day.temp_high_f, "°F")}`;
}

function renderForecastPanel() {
  const svc = selectedService();
  const wind = svc ? svc.wind_sensitive : false;
  if (!selectedDate) {
    forecastHeading.textContent = "Pick a day to see its forecast";
    suggestionBox.hidden = true;
    return;
  }
  const day = dayInfo(selectedDate);
  const b = badgeFor(day, wind);
  forecastHeading.textContent = formatDay(selectedDate, { weekday: "long" });
  const advice = b === "go"
    ? "Good weather for this visit. Go ahead and book it."
    : b === "watch"
      ? "Some weather risk. You can still book this day; the crew keeps an eye on the forecast."
      : b === "reschedule"
        ? "The forecast is poor for this day. You can still book it, but the dispatcher may propose a better day."
        : "No forecast for this day yet.";
  forecastDetail.innerHTML = `
    <div class="forecast-card day-${b}">
      <div class="forecast-card-top">
        <strong>${escapeHtml(weatherText(day ? day.weather_code : null))}</strong>
        <span class="badge badge-${b}">${badgeText(b)}</span>
      </div>
      <dl class="forecast-stats">
        <div><dt>Rain</dt><dd>${escapeHtml(roundOrDash(day ? day.rain_probability : null, "%"))}</dd></div>
        <div><dt>Wind</dt><dd>${escapeHtml(roundOrDash(day ? day.wind_mph : null, " mph"))}</dd></div>
        <div><dt>High</dt><dd>${escapeHtml(roundOrDash(day ? day.temp_high_f : null, "°F"))}</dd></div>
      </dl>
      <p class="forecast-advice">${escapeHtml(advice)}${wind ? " This service is wind-sensitive, so wind counts toward the badge." : ""}</p>
      ${day && day.fetched_at ? `<p class="hint">Open-Meteo forecast, checked ${escapeHtml(formatStamp(day.fetched_at))}.</p>` : ""}
    </div>`;

  if (b === "watch" || b === "reschedule") {
    const picks = nearestGoDays(selectedDate, wind);
    suggestionBox.hidden = picks.length === 0;
    suggestionChips.innerHTML = picks.map((d) => `<button type="button" class="day-chip" data-date="${d.date}">${escapeHtml(formatDay(d.date))} · Go</button>`).join("");
  } else {
    suggestionBox.hidden = true;
  }
}

function selectDate(date) {
  selectedDate = date;
  renderDays();
  renderForecastPanel();
}

dayChoices.addEventListener("click", (event) => {
  const btn = event.target.closest("button[data-date]");
  if (!btn || btn.disabled) return;
  selectDate(btn.dataset.date);
});

suggestionChips.addEventListener("click", (event) => {
  const btn = event.target.closest("button[data-date]");
  if (!btn) return;
  selectDate(btn.dataset.date);
  const chosen = dayChoices.querySelector(`button[data-date="${btn.dataset.date}"]`);
  if (chosen) chosen.focus();
});

serviceChoices.addEventListener("change", () => {
  renderDays();
  renderForecastPanel();
});

function setMessage(text, kind) {
  message.textContent = text;
  message.className = "form-message" + (kind ? ` is-${kind}` : "");
}

function errorText(code) {
  return {
    bad_first_name: "Please enter a first name using letters only.",
    bad_area: "Please enter a general area or neighborhood (no street numbers).",
    bad_service: "Please pick a service.",
    bad_time_window: "Please pick a time window.",
    bad_date: "Please pick a day in the booking window.",
    day_full: "That day is fully booked. Please pick another day.",
    rate_limited_session: "You’ve made several bookings in the last hour. Please try again later.",
    rate_limited_global: "The demo booking limit for this hour has been reached. Please try again later.",
  }[code] || "The booking could not be saved right now. Please try again.";
}

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  const svc = selectedService();
  const window_ = form.querySelector('input[name="time_window"]:checked');
  const first = document.getElementById("first-name").value.trim();
  const area = document.getElementById("area").value.trim();
  if (!svc) return setMessage("Please pick a service.", "error");
  if (!selectedDate) return setMessage("Please pick a day.", "error");
  if (!first) return setMessage("Please enter a first name.", "error");
  if (!area) return setMessage("Please enter a general area or neighborhood.", "error");

  bookBtn.disabled = true;
  setMessage("Saving your booking…");
  const { data, error } = await db.rpc("create_greenline_booking", {
    p_session_id: getSessionId(),
    p_first_name: first,
    p_area: area,
    p_service: svc.service,
    p_date: selectedDate,
    p_time_window: window_ ? window_.value : "",
  });
  bookBtn.disabled = false;
  if (error || !data || !data.ok) {
    setMessage(errorText(data && data.error), "error");
    if (data && data.error === "day_full") await loadOptions();
    return;
  }
  setMessage("");
  try { sessionStorage.setItem(TOKEN_KEY, data.booking_token || ""); } catch { /* ignore */ }
  showConfirmation(data);
});

function setBlog(step, state, meta, flag) {
  const el = document.querySelector(`.auto-step[data-step="${step}"]`);
  if (!el) return;
  el.classList.remove("is-ready", "is-done", "is-skipped");
  if (state) el.classList.add(state);
  document.getElementById(`blog-${step}-meta`).textContent = meta;
  document.getElementById(`blog-${step}-flag`).textContent = flag;
}

function renderConfirmation(b) {
  document.getElementById("confirm-name").textContent = b.first_name || "there";
  document.getElementById("confirm-ref").textContent = b.booking_ref;
  document.getElementById("confirm-service").textContent = b.service + (b.wind_sensitive ? " (wind-sensitive)" : "");
  const moved = b.dispatch_status === "approved" && b.approved_new_date;
  document.getElementById("confirm-day").textContent = moved
    ? `${formatDay(b.scheduled_date, { weekday: "long" })} (moved from ${formatDay(b.approved_original_date)})`
    : formatDay(b.scheduled_date, { weekday: "long" });
  document.getElementById("confirm-window").textContent = b.time_window;
  document.getElementById("confirm-area").textContent = b.area || "—";
  const badge = b.dispatch_status === "approved" ? "approved" : b.badge;
  document.getElementById("confirm-forecast").innerHTML = `
    <div class="forecast-card day-${b.badge}">
      <div class="forecast-card-top">
        <strong>Forecast snapshot · ${escapeHtml(formatDay(b.scheduled_date))}</strong>
        <span class="badge badge-${badge}">${b.dispatch_status === "approved" ? "Rescheduled" : badgeText(b.badge)}</span>
      </div>
      <p class="forecast-advice">${escapeHtml(b.forecast_summary || "Forecast not available yet.")}</p>
      ${b.proposed_new_date ? `<p class="hint">Proposed better day: ${escapeHtml(formatDay(b.proposed_new_date))}.</p>` : ""}
    </div>`;

  setBlog(1, "is-done", `${b.booking_ref} saved ${formatStamp(b.created_at)} and added to the schedule.`, "Saved");
  setBlog(2, b.forecast_checked_at ? "is-done" : "", b.forecast_checked_at
    ? `Open-Meteo forecast checked ${formatStamp(b.forecast_checked_at)}: ${badgeText(b.badge)}.`
    : "No forecast for this day yet.", b.forecast_checked_at ? "Checked" : "Waiting");

  const s = b.sheet_status;
  if (s === "sent") {
    const when = b.sheet_logged_at ? ` at ${formatStamp(b.sheet_logged_at)}` : "";
    setBlog(3, "is-done", `Logged to the Greenline Bookings sheet${when}.`, "Logged to sheet");
    setBlog(4, "is-ready", "Handed to Zapier once the sheet row lands. This log cannot confirm that the email was delivered.", "Handed to Zapier");
  } else if (s === "waiting_for_apps_script_type") {
    setBlog(3, "is-skipped", "Waiting: the shared Apps Script needs the new “booking” type deployed before it can log bookings to the Greenline Bookings sheet.", "Waiting on redeploy");
    setBlog(4, "", "The confirmation email is sent by the Zap only after the sheet row lands.", "Not sent");
  } else if (s === "skipped") {
    setBlog(3, "is-skipped", "Skipped because the hourly cap of five booking confirmations was reached.", "Skipped");
    setBlog(4, "is-skipped", "No confirmation was handed to Zapier.", "Not sent");
  } else if (s === "failed") {
    setBlog(3, "is-skipped", "The sheet hook did not confirm a row for this booking.", "Failed");
    setBlog(4, "is-skipped", "No confirmation was handed to Zapier.", "Not sent");
  } else if (s === "queued") {
    setBlog(3, "is-ready", "The sheet hook is queued. Waiting for the Apps Script response.", "Queued");
    setBlog(4, "", "The confirmation is handed to Zapier only after the sheet row lands.", "Waiting");
  } else {
    setBlog(3, "", "No sheet log recorded for this booking.", "Waiting");
    setBlog(4, "", "No confirmation was handed to Zapier.", "Waiting");
  }
}

let pollToken = 0;
async function pollStatus(token) {
  const mine = ++pollToken;
  for (let i = 0; i < 12; i += 1) {
    await new Promise((r) => setTimeout(r, 2000));
    if (mine !== pollToken) return;
    const { data } = await db.rpc("get_greenline_booking_status", { p_token: token });
    if (data && data.ok) {
      renderConfirmation(data);
      if (!["queued"].includes(data.sheet_status)) return;
    }
  }
}

function showConfirmation(data) {
  formSection.hidden = true;
  confirmation.hidden = false;
  renderConfirmation(data);
  confirmation.scrollIntoView({ behavior: "smooth", block: "start" });
  if (data.booking_token && data.sheet_status === "queued") pollStatus(data.booking_token);
}

bookAnother.addEventListener("click", async () => {
  pollToken += 1;
  confirmation.hidden = true;
  formSection.hidden = false;
  selectedDate = null;
  document.getElementById("first-name").value = "";
  await loadOptions();
  formSection.scrollIntoView({ behavior: "smooth", block: "start" });
});

async function loadOptions() {
  const { data, error } = await db.rpc("get_greenline_booking_options");
  if (error || !data || !data.ok) {
    serviceChoices.innerHTML = '<p class="hint">Booking options could not be loaded right now.</p>';
    return;
  }
  options = data;
  if (selectedDate && !bookableDays().some((d) => d.date === selectedDate)) selectedDate = null;
  renderServices();
  renderDays();
  renderForecastPanel();
}

await loadOptions();
db.channel("greenline-booking")
  .on("postgres_changes", { event: "*", schema: "public", table: "greenline_forecast_days" }, () => loadOptions())
  .subscribe();
