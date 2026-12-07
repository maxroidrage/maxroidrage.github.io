> This project now lives in the combined Wren & Watt site: [https://maxroidrage.github.io/projects/wren-and-watt/area-checker.html](https://maxroidrage.github.io/projects/wren-and-watt/area-checker.html). This folder redirects there.

# Service-area checker — Wren & Watt Appliance Co.

A tool I've built for service businesses that need a clear answer to a simple question: “Do you come to my address, and what will travel cost?”

## Problem

Home-service companies often list a city or a rough radius on their site. Customers still end up calling to ask whether their street is in range, how long a technician will take, and whether a trip fee applies. Dispatchers spend time answering the same questions, and the real answer depends on driving distance — not a straight line on a map.

## Solution

This page is a public service-area checker for a fictional Raleigh, NC appliance company, Wren & Watt Appliance Co. A visitor enters an address and immediately sees:

- Whether the stop is inside a 25-mile service radius from the shop
- Driving distance and typical drive time from the shop
- The travel-fee tier (included under 10 miles, $25 for 10–20, $45 for 20–25)
- The nearest technician, by name and ETA
- A map of the shop, technician home bases, the service radius, and the driving route

Travel fees are based on driving distance from the shop. The assigned technician is the one with the shortest driving time from their home base to the customer.

The same brand — name, logo, colors, and type — is meant to be reused on a later repair job-board project.

This is a demonstration with fictional staff and a fictional shop address, built to show how the workflow works. It is not a real company.

## Tech

- **Nominatim** (OpenStreetMap) geocodes the address. Requests run only on submit, at no more than one per second, in line with the public usage policy.
- **OSRM** (the public demo routing server) computes driving distance, time, and the route line. If routing is unavailable, the page falls back to a straight-line (haversine) distance and a 30 mph time estimate.
- **Leaflet** with OpenStreetMap tiles draws the map, including standard OSM attribution.
- **Vanilla HTML, CSS, and JavaScript** — static files, no build step, no backend, and no API keys — so the page can be hosted on GitHub Pages.

Brand tokens live in the `:root` block at the top of `css/styles.css` so later pages can share the same look.

## Local preview

Serve the folder with any static server, for example:

```bash
python3 -m http.server 4173
```

Then open [http://localhost:4173/](http://localhost:4173/). You can also deep-link a lookup with `?address=500%20Fayetteville%20St,%20Raleigh,%20NC`.
