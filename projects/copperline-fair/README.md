# Copperline Makers Fair

A fictional one-day makers fair in Durham, built as a portfolio project for [Bryan Sadler](https://maxroidrage.github.io/). Live at <https://maxroidrage.github.io/projects/copperline-fair/>.

Guests can register for a general, VIP, or volunteer ticket, see a live seats-remaining count, and receive a QR ticket generated in the browser. A demo check-in desk scans or accepts a typed ticket number. The fair, venue, and makers are fictional — not a real event.

## Pages

- `index.html` — event page (hero, schedule, makers, live seats, registration form, automation log, and About this build)
- `ticket.html` — issued ticket, QR code, PNG download, and add-to-calendar (`.ics`) file
- `check-in.html` — demo staff desk (camera scan or typed code)

There is no phone number or call button. The registration form does not collect an email address; when the sheet-and-email hop is armed, confirmations go only to bryanwsadler@gmail.com as a stand-in inbox.

## Sheet and email hook (not armed yet)

The notify function is written in the database, but the trigger is **not armed** until the existing Apps Script web app is updated as a New version (same URL) to accept `type: "registration"`. The same Code.gs update also adds `type: "reschedule"` for the upcoming Greenline Landscape Co. weather project, so that deployment only has to happen once more.

To update the existing web app without changing its URL:

1. Open the Apps Script project that already powers the shared web app.
2. Replace `Code.gs` with the contents of `apps-script/Code.gs` in this folder (or `projects/repair-log/apps-script/Code.gs`). **Keep the `SHARED_SECRET` already in the project.** Do not paste the `REPLACE_WITH_A_LONG_RANDOM_SECRET` placeholder from the repo.
3. Deploy → Manage deployments → edit the existing web app (pencil) → Version: **New version** → Deploy. The URL stays the same, so Supabase Vault does not need to change.
4. After that, the database trigger in `supabase/enable-notify-trigger.sql` can be added so new registrations append to [Copperline Makers Fair Registrations](https://docs.google.com/spreadsheets/d/1c7ahTdQBAcq-CxTGgXIKyeGPJ_gFsvBwXvZHfywyb60/edit) (tab: Registrations). Missing or `repair_job` payloads continue to use the Repair Log path; `special` continues to use Goldfinch Café Specials.

New registrations will be de-duplicated by registration id and capped at five successful sheet sends per hour, separate from the Wren & Watt and Goldfinch caps.

## Libraries

QR generation uses vendored [qrcode-generator 1.4.4](https://www.npmjs.com/package/qrcode-generator). Check-in uses the BarcodeDetector API where available, with a vendored [jsQR 1.4.0](https://www.npmjs.com/package/jsqr) fallback.
