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
const dateInput = document.getElementById("booking-date");
const PENDING_TEXT = "Forecast not available yet. We’ll check the weather as your date gets closer.";
let dateError = "";
const formOpenedAt = performance.now();
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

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
  return b === "go" ? "Go" : b === "watch" ? "Watch" : b === "reschedule" ? "Reschedule" : "Pending forecast";
}

function selectedService() {
  const el = form.querySelector('input[name="service"]:checked');
  if (!el) return null;
  return { service: el.value, wind_sensitive: el.dataset.wind === "true" };
}

function forecastDays() {
  if (!options) return [];
  return options.days.filter((d) => d.date >= options.first_date && (!options.forecast_last_date || d.date <= options.forecast_last_date));
}

function inForecastRange(date) {
  return Boolean(options && options.forecast_last_date && date >= options.today && date <= options.forecast_last_date);
}

function bookedOn(date) {
  if (!options) return 0;
  const d = dayInfo(date);
  if (d) return Number(d.booked) || 0;
  return Number((options.booked_by_date || {})[date]) || 0;
}

function isFull(date) {
  return bookedOn(date) >= Number(options.day_capacity);
}

function addDays(iso, n) {
  const d = new Date(Date.parse(iso + "T12:00:00Z") + n * 86400000);
  return d.toISOString().slice(0, 10);
}

function dayLabel(iso) {
  if (!iso) return "";
  const y = iso.slice(0, 4);
  const thisYear = options && options.today ? options.today.slice(0, 4) : y;
  return y === thisYear ? formatDay(iso) : formatDay(iso, {}, true);
}

function dayInfo(date) {
  return options ? options.days.find((d) => d.date === date) : null;
}

function renderServices() {
  const current = selectedService();
  const currentName = current ? current.service : (options.services[0] && options.services[0].service);
  serviceChoices.innerHTML = options.services.map((s) => `
    <label class="service-choice">
      <input type="radio" name="service" value="${escapeHtml(s.service)}" data-wind="${s.wind_sensitive ? "true" : "false"}" ${s.service === currentName ? "checked" : ""} />
      <span class="service-name">${escapeHtml(s.service)}</span>
      ${s.wind_sensitive ? "<small>Wind-sensitive</small>" : ""}
    </label>`).join("");
}

function renderDays() {
  const svc = selectedService();
  const wind = svc ? svc.wind_sensitive : false;
  const days = forecastDays();
  if (options) {
    dateInput.min = options.first_date;
    dateInput.max = options.last_date;
    const months = options.max_booking_months || 12;
    dayHint.textContent = `Book any date from ${dayLabel(options.first_date)} to ${dayLabel(options.last_date)} (up to ${months} months ahead). The forecast covers ${dayLabel(options.first_date)} to ${dayLabel(options.forecast_last_date)}; later dates are booked as “Pending forecast”.`;
  }
  if (selectedDate && dateInput.value !== selectedDate) dateInput.value = selectedDate;
  dayChoices.innerHTML = days.map((d) => {
    const b = badgeFor(d, wind);
    const full = isFull(d.date);
    const pressed = selectedDate === d.date;
    return `<button type="button" class="day-choice day-${b}${pressed ? " is-selected" : ""}" aria-pressed="${pressed ? "true" : "false"}" data-date="${d.date}" ${full ? "disabled" : ""}>
      <strong>${escapeHtml(formatDay(d.date))}</strong>
      <span>${escapeHtml(roundOrDash(d.rain_probability, "%"))} rain</span>
      <span>${full ? "Fully booked" : badgeText(b)}</span>
    </button>`;
  }).join("");
}

function dateDiffDays(a, b) {
  return Math.round((Date.parse(a + "T12:00:00Z") - Date.parse(b + "T12:00:00Z")) / 86400000);
}

function nearestGoDays(date, wind) {
  return forecastDays()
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
    forecastHeading.textContent = "Pick a date to see its forecast";
    suggestionBox.hidden = true;
    if (dateError) {
      forecastDetail.innerHTML = `<p class="form-message is-error">${escapeHtml(dateError)}</p>`;
    }
    return;
  }
  forecastHeading.textContent = dayLabel(selectedDate);

  if (!inForecastRange(selectedDate)) {
    forecastDetail.innerHTML = `
      <div class="forecast-card day-pending">
        <div class="forecast-card-top">
          <strong>No forecast yet for this date</strong>
          <span class="badge badge-pending">Pending forecast</span>
        </div>
        <p class="forecast-advice">${escapeHtml(PENDING_TEXT)}</p>
        <p class="hint">You can still book this date. Once it comes within the 16-day Open-Meteo forecast, the daily check gives it a Go, Watch, or Reschedule badge, and the dispatcher can propose a better day if needed.</p>
      </div>`;
    suggestionBox.hidden = true;
    return;
  }

  const day = dayInfo(selectedDate);
  let b = badgeFor(day, wind);
  if (!day) b = "pending";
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
      ${isFull(selectedDate) ? `<p class="form-message is-error">This day is fully booked (${options.day_capacity} online bookings). Please pick another date.</p>` : ""}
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
  dateError = "";
  dateInput.value = date || "";
  dateInput.setCustomValidity("");
  renderDays();
  renderForecastPanel();
}

// Validate a date typed or picked in the native date input.
function applyDateInput() {
  const v = dateInput.value;
  dateError = "";
  if (!v || !options) {
    selectedDate = null;
  } else if (v < options.first_date) {
    selectedDate = null;
    dateError = `Please pick a date from ${dayLabel(options.first_date)} onward.`;
  } else if (v > options.last_date) {
    selectedDate = null;
    dateError = `Please pick a date on or before ${dayLabel(options.last_date)} (${options.max_booking_months || 12} months ahead).`;
  } else {
    selectedDate = v;
  }
  renderDays();
  renderForecastPanel();
}

dateInput.addEventListener("change", applyDateInput);
dateInput.addEventListener("input", applyDateInput);

dayChoices.addEventListener("click", (event) => {
  const btn = event.target.closest("button[data-date]");
  if (!btn || btn.disabled) return;
  selectDate(btn.dataset.date);
});

suggestionChips.addEventListener("click", (event) => {
  const btn = event.target.closest("button[data-date]");
  if (!btn) return;
  selectDate(btn.dataset.date);
  dateInput.focus();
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
    bad_date: "Please pick a date from tomorrow up to 12 months ahead.",
    day_full: "That day is fully booked. Please pick another day.",
    bad_email: "Please enter a valid email address for the confirmation.",
    too_fast: "That was submitted very quickly. Please check your details and try again.",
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
  const emailEl = document.getElementById("email");
  const email = emailEl.value.trim();
  const honeypot = document.getElementById("company-website").value;
  if (!svc) return setMessage("Please pick a service.", "error");
  if (!selectedDate) return setMessage(dateError || "Please pick a date.", "error");
  if (isFull(selectedDate)) return setMessage("That day is fully booked. Please pick another date.", "error");
  if (!first) return setMessage("Please enter a first name.", "error");
  if (!area) return setMessage("Please enter a general area or neighborhood.", "error");
  if (!email || !EMAIL_RE.test(email) || !emailEl.checkValidity()) return setMessage("Please enter a valid email address for the confirmation.", "error");

  bookBtn.disabled = true;
  setMessage("Saving your booking…");
  const { data, error } = await db.rpc("create_greenline_booking", {
    p_session_id: getSessionId(),
    p_first_name: first,
    p_area: area,
    p_service: svc.service,
    p_date: selectedDate,
    p_time_window: window_ ? window_.value : "",
    p_email: email,
    p_website: honeypot,
    p_elapsed_ms: Math.round(performance.now() - formOpenedAt),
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
  const emailRow = document.getElementById("confirm-email-row");
  emailRow.hidden = !b.email_masked;
  document.getElementById("confirm-email").textContent = b.email_masked || "—";
  document.getElementById("confirm-forecast").innerHTML = `
    <div class="forecast-card day-${b.badge}">
      <div class="forecast-card-top">
        <strong>Forecast snapshot · ${escapeHtml(formatDay(b.scheduled_date))}</strong>
        <span class="badge badge-${b.badge}">${badgeText(b.badge)}</span>
      </div>
      <p class="forecast-advice">${escapeHtml(b.forecast_summary || (b.badge === "pending" ? PENDING_TEXT : "Forecast not available yet."))}</p>
      ${b.proposed_new_date ? `<p class="hint">Proposed better day: ${escapeHtml(formatDay(b.proposed_new_date))}.</p>` : ""}
    </div>`;

  setBlog(1, "is-done", `${b.booking_ref} saved ${formatStamp(b.created_at)} and added to the schedule.`, "Saved");
  if (b.badge === "pending") {
    setBlog(2, "", "Pending forecast: this date is beyond the 16-day Open-Meteo forecast. The daily check will give it a Go, Watch, or Reschedule badge once it enters the forecast window.", "Pending forecast");
  } else {
    setBlog(2, b.forecast_checked_at ? "is-done" : "", b.forecast_checked_at
      ? `Open-Meteo forecast checked ${formatStamp(b.forecast_checked_at)}: ${badgeText(b.badge)}.`
      : "No forecast for this day yet.", b.forecast_checked_at ? "Checked" : "Waiting");
  }

  const s = b.sheet_status;
  const cappedByLimit = ["skipped_email_daily_limit", "skipped_hourly_cap"].includes(b.email_result);
  const limitText = b.email_result === "skipped_email_daily_limit"
    ? "Email limit reached for this address today (five confirmations per address in 24 hours)"
    : "Email limit reached for this hour (five booking confirmations site-wide)";
  if (s === "sent") {
    const when = b.sheet_logged_at ? ` at ${formatStamp(b.sheet_logged_at)}` : "";
    setBlog(3, "is-done", `Logged to the Greenline Bookings sheet${when}.`, "Logged to sheet");
    if (cappedByLimit) {
      setBlog(4, "is-skipped", `${limitText}; the booking is logged to the sheet for the owner alert, with the customer email left blank so no confirmation is sent to you.`, "Confirmation skipped");
    } else {
      setBlog(4, "is-ready", "Handed to Zapier once the sheet row lands. This log cannot confirm that the email was delivered.", "Handed to Zapier");
    }
  } else if (s === "waiting_for_apps_script_type") {
    setBlog(3, "is-skipped", "Not logged: this booking was made before confirmation emails were switched on, so nothing was sent to the Greenline Bookings sheet.", "Not logged");
    setBlog(4, "", "No confirmation email was sent for this booking.", "Not sent");
  } else if (s === "skipped") {
    const dailyEmail = b.email_result === "skipped_email_daily_limit";
    setBlog(3, "is-skipped", dailyEmail
      ? "Email limit reached for this address today (five confirmations per address in 24 hours); booking is still saved."
      : "Email limit reached for this hour (five booking confirmations site-wide); booking is still saved.", "Skipped");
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
  if (selectedDate && options && (selectedDate < options.first_date || selectedDate > options.last_date)) selectedDate = null;
  renderServices();
  renderDays();
  renderForecastPanel();
}

await loadOptions();
db.channel("greenline-booking")
  .on("postgres_changes", { event: "*", schema: "public", table: "greenline_forecast_days" }, () => loadOptions())
  .subscribe();
