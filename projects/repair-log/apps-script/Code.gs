/**
 * Wren & Watt — append a completed job to the Repair Log sheet.
 *
 * Deploy this as a Web app from the spreadsheet:
 *  1. Open the sheet, then Extensions → Apps Script.
 *  2. Paste this file, set SHARED_SECRET to a long random string
 *     (the same value you will store in Supabase Vault).
 *  3. Deploy → New deployment → Type: Web app.
 *     Execute as: Me
 *     Who has access: Anyone
 *     (The shared secret is what authorizes the request.
 *      Do not put this URL in the public website.)
 *  4. Copy the web app URL into Supabase Vault (and tell the agent
 *     so the database trigger can be turned on).
 */
const SPREADSHEET_ID = "18tkwskt43qgr3iqJbfMTK6Lj8gqjV6rOZ2qND3KhyMI";
const SHEET_NAME = "Completed Jobs";
const SHARED_SECRET = "REPLACE_WITH_A_LONG_RANDOM_SECRET";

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

    const sheet = SpreadsheetApp.openById(SPREADSHEET_ID).getSheetByName(SHEET_NAME);
    if (!sheet) {
      return json({ ok: false, error: "sheet not found" });
    }
    sheet.appendRow(row);
    return json({ ok: true });
  } catch (err) {
    return json({ ok: false, error: String(err) });
  }
}
