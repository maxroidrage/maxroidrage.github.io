# The Goldfinch

A fictional neighborhood café in Raleigh, built as a portfolio project for [Bryan Sadler](https://maxroidrage.github.io/). Live at <https://maxroidrage.github.io/projects/goldfinch-cafe/>.

The kitchen can publish a daily special, the public menu board updates immediately, a row can be logged to a Specials sheet, a subscriber email can follow from a Zap, and a shareable social graphic is drawn in the browser. The café, address, and kitchen are fictional — not a real restaurant.

## Pages

- `index.html` — menu, live “Today’s Specials” board, automation log, and About this build
- `this-week.html` — published and sold-out specials for the current week
- `manager.html` — demo manager board (noindex) plus the social graphic and caption tool
- `contact.html` — demo form that does not store personal data or collect emails

There is no phone number or call button.

## Sheet and email hook (live)

The database trigger is armed. When a special is first published, a server-side hook posts to the existing Apps Script web app with `type: "special"`. That appends one row to [Goldfinch Café Specials](https://docs.google.com/spreadsheets/d/1TP-3FzaNxmR8HtmGKvzon2WjXusIl4zi9k9bUr2LT5Q/edit) (tab: Today’s Specials). The live Zap **Goldfinch Café — today’s specials email** then sends a branded email to the stand-in subscriber. Missing or `repair_job` payloads continue to use the Wren & Watt Repair Log path. Specials sends are de-duplicated per special and capped at five successful sends per hour, separate from the repair-log cap.

If you need to change `Code.gs` later, keep the URL stable:

1. Open the Apps Script project that already powers the shared web app.
2. Paste the updated `apps-script/Code.gs` (or `projects/repair-log/apps-script/Code.gs`). **Keep the `SHARED_SECRET` already in the project.** Do not paste the `REPLACE_WITH_A_LONG_RANDOM_SECRET` placeholder from the repo.
3. Deploy → Manage deployments → edit the existing web app (pencil) → Version: **New version** → Deploy. The URL stays the same, so Supabase Vault does not need to change.

## Social graphic

The manager board draws a 1080×1080 PNG in the browser and fills a template caption. `js/social.js` exposes `writeCaption(special)` as the hook for a later AI-written caption. Nothing is posted to a social account.
