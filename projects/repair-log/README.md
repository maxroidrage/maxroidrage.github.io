# Repair log — Wren & Watt Appliance Co.

A workflow I've built for service businesses that want finished jobs to show up on a public board the moment a technician marks the work complete.

## Problem

When a repair is done, the office still has to tell the rest of the shop, update anything customers can see, log the job for the record, and let the customer know. Those steps are easy to skip or delay if they all happen by hand.

## Solution

This project is a public completed-jobs slideshow and a clearly labeled demo staff board, for a fictional Raleigh appliance company, Wren & Watt Appliance Co.

- Staff enter the technician, appliance type, model number, short repair notes, the completion date, and the status.
- Marking a job **Completed** records it and updates the public slideshow live (including in another open tab) through Supabase Realtime.
- An automation log lights up the intended Zap steps. Steps 1 and 2 actually run in this demo. Steps 3 and 4 — log the job to a Google Sheet, then send a customer email — are marked **ready to connect**. This pass does not create or authenticate a Zap, and it does not fake a successful send.

The company and technician names are fictional. The form does not collect customer emails, phone numbers, or full names, and submissions are public sample data that may be reset.

## Tech

- **Supabase** (Postgres, Row Level Security, Realtime) stores jobs and pushes live changes to the public page.
- Inserts are length-limited and rate-limited (a few per browser session per hour, plus a global hourly cap). The anonymous key cannot delete rows.
- **Vanilla HTML, CSS, and JavaScript** — static files, no build step — hosted on GitHub Pages.
- The slideshow is a native scroll-snap carousel with previous/next controls, markers, pause/play, keyboard support, pause on hover, and reduced-motion handling.

Brand tokens are reused from the service-area checker (`css/styles.css` `:root`).

## Connecting the Zap (next pass)

Webhooks by Zapier is still a Premium app, so a Catch Hook trigger cannot be turned on with Zapier's Free plan. Zapier's help article lists the webhook tutorial under every plan, but Zapier staff confirmed in October 2026 that Webhooks by Zapier remains premium.

The free-plan pattern that still works — and stays inside the Free plan's two-step Zap limit — is:

1. Create a Google Sheet with a header row for the job fields (technician, appliance, model, notes, completed date, status).
2. When a job is marked completed, a small backend or a Google Apps Script appends one row to that sheet. GitHub Pages has no server, so this hop cannot live in the static site itself.
3. In Zapier, create a two-step Zap: trigger **Google Sheets → New Spreadsheet Row** (instant; Sheets is not a premium app), action **Gmail → Send Email**.
4. Map the sheet columns into the email, then turn the Zap on. Use a personal (not Team Drive) spreadsheet so the trigger stays instant.

We'll wire that Sheet + Gmail Zap together in a later pass.

## Local preview

Serve the portfolio repo root with any static server, for example:

```bash
python3 -m http.server 4173
```

Then open [http://localhost:4173/projects/repair-log/](http://localhost:4173/projects/repair-log/) and [http://localhost:4173/projects/repair-log/admin.html](http://localhost:4173/projects/repair-log/admin.html).
