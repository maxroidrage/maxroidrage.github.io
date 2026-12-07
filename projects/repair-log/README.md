> This project now lives in the combined Wren & Watt site: [https://maxroidrage.github.io/projects/wren-and-watt/](https://maxroidrage.github.io/projects/wren-and-watt/). Completed jobs are at `jobs.html` and the staff board is at `staff.html`. This folder redirects there. Apps Script source in `apps-script/` is unchanged.

# Repair log — Wren & Watt Appliance Co.

A workflow I've built for service businesses that want finished jobs to show up on a public board the moment a technician marks the work complete.

## Problem

When a repair is done, the office still has to tell the rest of the shop, update anything customers can see, log the job for the record, and let the customer know. Those steps are easy to skip or delay if they all happen by hand.

## Solution

This project is a public completed-jobs slideshow and a clearly labeled demo staff board, for a fictional Raleigh appliance company, Wren & Watt Appliance Co.

- Staff enter the technician, appliance type, model number, short repair notes, the completion date, and the status.
- Marking a job **Completed** records it and updates the public slideshow live (including in another open tab) through Supabase Realtime.
- An automation log lights up as jobs complete. Steps 1 and 2 run in this demo (the job is recorded and the public slideshow updates over Realtime). Steps 3 and 4 read back from Supabase: they show **Logged to sheet** and **Email triggered** with a timestamp when the server-side hook succeeds, or a skipped state if the hourly cap was reached.

The company and technician names are fictional. The form does not collect customer emails, phone numbers, or full names, and submissions are public sample data that may be reset.

## Tech

- **Supabase** (Postgres, Row Level Security, Realtime) stores jobs and pushes live changes to the public page.
- Inserts are length-limited and rate-limited (a few per browser session per hour, plus a global hourly cap). The anonymous key cannot delete rows.
- **Vanilla HTML, CSS, and JavaScript** — static files, no build step — hosted on GitHub Pages.
- The slideshow is a native scroll-snap carousel with previous/next controls, markers, pause/play, keyboard support, pause on hover, and reduced-motion handling.

Brand tokens are reused from the service-area checker (`css/styles.css` `:root`).

## The live Zap

Webhooks by Zapier is still a Premium app, so this pipeline does not use a Catch Hook — that trigger would turn off after a Professional trial. The durable Free-plan pattern is a two-step Zap:

1. Google Sheet **Wren & Watt Repair Log**, tab **Completed Jobs**: https://docs.google.com/spreadsheets/d/18tkwskt43qgr3iqJbfMTK6Lj8gqjV6rOZ2qND3KhyMI/edit
2. Zapier Zap **Wren & Watt — completed job email** (on): trigger **Google Sheets → New Spreadsheet Row** (instant; personal Drive, not Team Drive), action **Gmail → Send Email**. Editor: https://zapier.com/workflow/01a24ebe-4495-79aa-8719-efb59103652b
3. The email is a branded Wren & Watt HTML message. Because the demo form collects no customer addresses, it is sent only to **bryanwsadler@gmail.com** as a stand-in customer.

This Sheet → Gmail path was tested end to end after publish: a new sheet row produced an inbox message that included the appliance, model, technician, completion date, and notes.

A **server-side append** now runs when a `repair_jobs` row becomes `completed`. GitHub Pages has no server, so the hook lives in the database: a trigger posts the job fields to a Google Apps Script web app, whose URL and shared secret are stored in Supabase Vault (never in the static frontend). The script is in [`apps-script/`](apps-script/). Appends are de-duplicated by job id and capped at five successful sends per hour so a busy demo cannot burn Zapier's 100 free tasks/month.

## Local preview

Serve the portfolio repo root with any static server, for example:

```bash
python3 -m http.server 4173
```

Then open [http://localhost:4173/projects/repair-log/](http://localhost:4173/projects/repair-log/) and [http://localhost:4173/projects/repair-log/admin.html](http://localhost:4173/projects/repair-log/admin.html).
