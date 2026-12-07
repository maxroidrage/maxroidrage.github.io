# The Goldfinch

A fictional neighborhood café in Raleigh, built as a portfolio project for [Bryan Sadler](https://maxroidrage.github.io/). Live at <https://maxroidrage.github.io/projects/goldfinch-cafe/>.

The kitchen can publish a daily special, the public menu board updates immediately, a row can be logged to a Specials sheet, a subscriber email can follow from a Zap, and a shareable social graphic is drawn in the browser. The café, address, and kitchen are fictional — not a real restaurant.

## Pages

- `index.html` — menu, live “Today’s Specials” board, automation log, and About this build
- `this-week.html` — published and sold-out specials for the current week
- `manager.html` — demo manager board (noindex) plus the social graphic and caption tool
- `contact.html` — demo form that does not store personal data or collect emails

There is no phone number or call button.

## Apps Script update (required before the sheet and email hops go live)

The notify hook is written in the database but **not armed**, so a published special cannot accidentally land on the Wren & Watt Repair Log sheet.

To extend the existing web app without changing its URL:

1. Open the Apps Script project that already powers the Repair Log web app (the one deployed for Wren & Watt).
2. Replace `Code.gs` with the contents of `apps-script/Code.gs` in this folder (or `projects/repair-log/apps-script/Code.gs`). **Keep the `SHARED_SECRET` already in the project.** Do not paste the `REPLACE_WITH_A_LONG_RANDOM_SECRET` placeholder from the repo.
3. Deploy → Manage deployments → edit the existing web app (pencil) → Version: **New version** → Deploy. The URL stays the same, so Supabase Vault does not need to change.
4. After that, the database trigger can be added so published specials append to [Goldfinch Café Specials](https://docs.google.com/spreadsheets/d/1TP-3FzaNxmR8HtmGKvzon2WjXusIl4zi9k9bUr2LT5Q/edit) (tab: Today’s Specials). Missing or `repair_job` payloads continue to use the Repair Log path.

## Social graphic

The manager board draws a 1080×1080 PNG in the browser and fills a template caption. `js/social.js` exposes `writeCaption(special)` as the hook for a later AI-written caption. Nothing is posted to a social account.
