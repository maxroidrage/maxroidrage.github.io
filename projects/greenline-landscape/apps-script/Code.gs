/**
 * Shared web app for portfolio demos.
 *
 * Backward compatible with the Wren & Watt repair-log flow: if the
 * payload has no type, or type is "repair_job", a row is appended to
 * the Repair Log "Completed Jobs" tab (same columns as before).
 *
 * If type is "special", a row is appended to Goldfinch Café Specials,
 * tab "Today's Specials".
 *
 * If type is "registration", a row is appended to Copperline Makers
 * Fair Registrations, tab "Registrations".
 *
 * If type is "reschedule", a row is appended to Greenline Reschedule
 * Notices, tab "Reschedule Notices". (For the upcoming weather-aware
 * landscaping project; the hook is not used until that build.)
 *
 * If type is "call_report", a row is appended to Vantage Home Solar
 * Call Reports (tab "Call Reports"), which triggers the Vantage manager
 * alert Zap.
 *
 * If type is "booking", a row is appended to Greenline Bookings
 * (tab "Bookings"), which can trigger a booking confirmation Zap.
 * Column J is the booker's email (added for the Greenline booking
 * confirmation; the Supabase hook sends it as "email").
 * The Greenline customer booking page hook is built but disabled
 * until this version is deployed.
 *
 * IMPORTANT when updating an existing deployment:
 *  - Keep the SHARED_SECRET already in this Apps Script project.
 *    Do not replace it with the placeholder below.
 *  - Deploy → Manage deployments → edit the existing web app →
 *    Version: New version → Deploy. The URL stays the same, so
 *    Supabase Vault does not need to change.
 */
const REPAIR_SPREADSHEET_ID = "18tkwskt43qgr3iqJbfMTK6Lj8gqjV6rOZ2qND3KhyMI";
const REPAIR_SHEET_NAME = "Completed Jobs";
const SPECIALS_SPREADSHEET_ID = "1TP-3FzaNxmR8HtmGKvzon2WjXusIl4zi9k9bUr2LT5Q";
const SPECIALS_SHEET_NAME = "Today's Specials";
const REGISTRATION_SPREADSHEET_ID = "1c7ahTdQBAcq-CxTGgXIKyeGPJ_gFsvBwXvZHfywyb60";
const REGISTRATION_SHEET_NAME = "Registrations";
const RESCHEDULE_SPREADSHEET_ID = "19zdz84YuPzYZSKkhOCbw8Q5fJeabFPj7x23MGU5FLJ0";
const RESCHEDULE_SHEET_NAME = "Reschedule Notices";

// Keep the secret already stored in the live Apps Script project.
// The value in this repo file is a placeholder only.
const SHARED_SECRET = "REPLACE_WITH_A_LONG_RANDOM_SECRET";

const CALL_REPORT_SPREADSHEET_ID = "1wKca1-A98tcrbO9mVVT3yM6UnvhoQJulA-A1bRYC3Qk";
const CALL_REPORT_SHEET_NAME = "Call Reports";

const BOOKING_SPREADSHEET_ID = "1TeAohqeOfkTFf7CQ_1exmgbu6wuntpmD4BduIW92Fwk";
const BOOKING_SHEET_NAME = "Bookings";

// Aliases so older notes that mention these names still read correctly.
const SPREADSHEET_ID = REPAIR_SPREADSHEET_ID;
const SHEET_NAME = REPAIR_SHEET_NAME;

function doPost(e) {
  const output = ContentService.createTextOutput;
  const json = (obj) =>
    output(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);

  try {
    if (!e || !e.postData || !e.postData.contents) {
      return json({ ok: false, error: "missing body" });
    }
    const payload = JSON.parse(e.postData.contents);
    if (!payload || payload.secret !== SHARED_SECRET) {
      return json({ ok: false, error: "unauthorized" });
    }

    const type = String(payload.type || "repair_job").toLowerCase();
    if (type === "special") {
      return appendSpecial(payload, json);
    }
    if (type === "registration") {
      return appendRegistration(payload, json);
    }
    if (type === "reschedule") {
      return appendReschedule(payload, json);
    }
    if (type === "call_report") {
      return appendCallReport(payload, json);
    }
    if (type === "booking") {
      return appendBooking(payload, json);
    }
    return appendRepairJob(payload, json);
  } catch (err) {
    return json({ ok: false, error: String(err) });
  }
}

function appendRepairJob(payload, json) {
  const row = [
    payload.logged_at || "",
    payload.job_id || "",
    payload.employee || "",
    payload.appliance_type || "",
    payload.model_number || "",
    payload.notes || "",
    payload.completed_on || "",
    payload.status || "completed",
  ];
  const sheet = SpreadsheetApp.openById(REPAIR_SPREADSHEET_ID).getSheetByName(REPAIR_SHEET_NAME);
  if (!sheet) {
    return json({ ok: false, error: "sheet not found" });
  }
  sheet.appendRow(row);
  return json({ ok: true, type: "repair_job" });
}

function appendSpecial(payload, json) {
  const tags = Array.isArray(payload.dietary_tags)
    ? payload.dietary_tags.join(", ")
    : (payload.dietary_tags || "");
  const row = [
    payload.logged_at || "",
    payload.special_id || "",
    payload.dish_name || "",
    payload.description || "",
    payload.price || "",
    payload.category || "",
    tags,
    payload.available_on || "",
    payload.status || "published",
  ];
  const sheet = SpreadsheetApp.openById(SPECIALS_SPREADSHEET_ID).getSheetByName(SPECIALS_SHEET_NAME);
  if (!sheet) {
    return json({ ok: false, error: "specials sheet not found" });
  }
  sheet.appendRow(row);
  return json({ ok: true, type: "special" });
}

function appendRegistration(payload, json) {
  const row = [
    payload.logged_at || "",
    payload.registration_id || "",
    payload.ticket_number || "",
    payload.display_name || "",
    payload.ticket_type || "",
    payload.interest || "",
    payload.ticket_url || "",
    payload.status || "registered",
  ];
  const sheet = SpreadsheetApp.openById(REGISTRATION_SPREADSHEET_ID).getSheetByName(REGISTRATION_SHEET_NAME);
  if (!sheet) {
    return json({ ok: false, error: "registrations sheet not found" });
  }
  sheet.appendRow(row);
  return json({ ok: true, type: "registration" });
}

function appendReschedule(payload, json) {
  const row = [
    payload.logged_at || "",
    payload.job_id || "",
    payload.customer || payload.customer_name || "",
    payload.service || "",
    payload.original_date || "",
    payload.forecast_summary || "",
    payload.rain_probability || "",
    payload.proposed_new_date || "",
    payload.status || "proposed",
  ];
  const sheet = SpreadsheetApp.openById(RESCHEDULE_SPREADSHEET_ID).getSheetByName(RESCHEDULE_SHEET_NAME);
  if (!sheet) {
    return json({ ok: false, error: "reschedule sheet not found" });
  }
  sheet.appendRow(row);
  return json({ ok: true, type: "reschedule" });
}

function appendCallReport(payload, json) {
  const row = [
    payload.logged_at || "",
    payload.report_id || "",
    payload.rep_name || "",
    payload.customer || "",
    payload.call_source || "",
    payload.score || "",
    payload.missed_questions || "",
    payload.coaching_note || "",
    payload.report_url || "",
  ];
  const sheet = SpreadsheetApp.openById(CALL_REPORT_SPREADSHEET_ID).getSheetByName(CALL_REPORT_SHEET_NAME);
  if (!sheet) {
    return json({ ok: false, error: "call reports sheet not found" });
  }
  sheet.appendRow(row);
  return json({ ok: true, type: "call_report" });
}

// Greenline Landscape Co. customer booking: first name and general area only.
function appendBooking(payload, json) {
  const row = [
    payload.logged_at || "",
    payload.booking_ref || "",
    payload.first_name || "",
    payload.area || "",
    payload.service || "",
    payload.booking_date || "",
    payload.time_window || "",
    payload.forecast_badge || "",
    payload.forecast_summary || "",
    payload.email || "",
  ];
  const sheet = SpreadsheetApp.openById(BOOKING_SPREADSHEET_ID).getSheetByName(BOOKING_SHEET_NAME);
  if (!sheet) {
    return json({ ok: false, error: "bookings sheet not found" });
  }
  sheet.appendRow(row);
  return json({ ok: true, type: "booking" });
}
