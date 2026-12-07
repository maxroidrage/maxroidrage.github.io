# Wren & Watt Appliance Co.

A combined, client-style portfolio site for a fictional Raleigh–Durham appliance-repair shop. It brings together the service-area checker and the completed-jobs / staff-board workflow under one header.

Live: [https://maxroidrage.github.io/projects/wren-and-watt/](https://maxroidrage.github.io/projects/wren-and-watt/)

## Pages

- `index.html` — Services (landing), including a combined About this build
- `area-checker.html` — address lookup (Photon, Nominatim, OSRM, Leaflet, request log)
- `jobs.html` — public completed-jobs slideshow and automation log
- `staff.html` — demo staff board (noindex)
- `contact.html` — fictional contact details and a demo form that does not send or store messages

Former URLs at `/projects/service-area-checker/` and `/projects/repair-log/` redirect here.

The company, staff, shop address, and contact email (`hello@wrenandwatt.example`) are fictional. The staff board is a public demo — do not enter real customer information. There is no phone number on these pages.

Hook credentials for the completed-job sheet append stay in Supabase Vault. Apps Script source remains under `../repair-log/apps-script/`.
