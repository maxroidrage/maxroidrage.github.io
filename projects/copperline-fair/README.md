# Copperline Makers Fair

A fictional one-day makers fair in Durham, built as a portfolio project for [Bryan Sadler](https://maxroidrage.github.io/). Live at <https://maxroidrage.github.io/projects/copperline-fair/>.

Guests can register for a general, VIP, or volunteer ticket, see a live seats-remaining count, and receive a QR ticket generated in the browser. A demo check-in desk scans or accepts a typed ticket number. The fair, venue, and makers are fictional — not a real event.

## Pages

- `index.html` — event page (hero, schedule, makers, live seats, registration form, automation log, and About this build)
- `ticket.html` — issued ticket, QR code, PNG download, and add-to-calendar (`.ics`) file
- `check-in.html` — demo staff desk (camera scan or typed code)

There is no phone number or call button. The registration form does not collect an email address; when the sheet-and-email hop is armed, confirmations go only to bryanwsadler@gmail.com as a stand-in inbox.

## Sheet and email hook (live)

The database trigger is armed. When a ticket is first issued, a server-side hook posts to the existing Apps Script web app with `type: "registration"`. That appends one row to [Copperline Makers Fair Registrations](https://docs.google.com/spreadsheets/d/1c7ahTdQBAcq-CxTGgXIKyeGPJ_gFsvBwXvZHfywyb60/edit) (tab: Registrations). The live Zap **Copperline Makers Fair — ticket confirmation email** then sends a branded confirmation to the stand-in inbox, with the ticket number and a link to the ticket page. Missing or `repair_job` payloads continue to use the Wren & Watt Repair Log path; `special` continues to use Goldfinch Café Specials. The shared script also accepts `type: "reschedule"` for the upcoming Greenline Landscape Co. weather project. Registration sends are de-duplicated per registration and capped at five successful sends per hour, separate from the other portfolio caps.

If you need to change `Code.gs` later, keep the URL stable:

1. Open the Apps Script project that already powers the shared web app.
2. Paste the updated `apps-script/Code.gs` (or `projects/repair-log/apps-script/Code.gs`). **Keep the `SHARED_SECRET` already in the project.** Do not paste the `REPLACE_WITH_A_LONG_RANDOM_SECRET` placeholder from the repo.
3. Deploy → Manage deployments → edit the existing web app (pencil) → Version: **New version** → Deploy. The URL stays the same, so Supabase Vault does not need to change.

## Libraries

QR generation uses vendored [qrcode-generator 1.4.4](https://www.npmjs.com/package/qrcode-generator). Check-in uses the BarcodeDetector API where available, with a vendored [jsQR 1.4.0](https://www.npmjs.com/package/jsqr) fallback.
