(() => {
  "use strict";

  const SHOP = {
    name: "Wren & Watt shop",
    address: "3500 Meridian Commerce Dr, Raleigh, NC 27616",
    lat: 35.8322,
    lon: -78.6156,
  };

  const RADIUS_MILES = 25;
  const METERS_PER_MILE = 1609.344;
  const FALLBACK_MPH = 30;
  const NOMINATIM_MIN_INTERVAL_MS = 1100;
  const FETCH_TIMEOUT_MS = 10000;
  const SUGGEST_DEBOUNCE_MS = 300;
  const SUGGEST_MIN_CHARS = 3;

  const TECHS = [
    { id: "maya", name: "Maya Chen", base: "Wake Forest", lat: 35.9728, lon: -78.5094 },
    { id: "luis", name: "Luis Ortega", base: "Cary", lat: 35.7915, lon: -78.789 },
    { id: "priya", name: "Priya Shah", base: "Garner", lat: 35.711, lon: -78.622 },
    { id: "calvin", name: "Calvin Brooks", base: "Knightdale", lat: 35.8195, lon: -78.4965 },
  ];

  const els = {
    form: document.getElementById("address-form"),
    input: document.getElementById("address-input"),
    submit: document.getElementById("submit-btn"),
    error: document.getElementById("form-error"),
    placeholder: document.getElementById("result-placeholder"),
    resultBody: document.getElementById("result-body"),
    log: document.getElementById("request-log"),
    logEmpty: document.getElementById("log-empty"),
    logClear: document.getElementById("log-clear"),
    chips: document.querySelectorAll(".chip"),
    suggest: document.getElementById("address-suggestions"),
  };

  let map;
  let layerShop;
  let layerTechs = [];
  let layerRadius;
  let layerResults;
  let lastNominatimAt = 0;
  let inflight = false;

  function haversineMiles(a, b) {
    const toRad = (d) => (d * Math.PI) / 180;
    const dLat = toRad(b.lat - a.lat);
    const dLon = toRad(b.lon - a.lon);
    const lat1 = toRad(a.lat);
    const lat2 = toRad(b.lat);
    const h =
      Math.sin(dLat / 2) ** 2 +
      Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLon / 2) ** 2;
    return 3958.7613 * 2 * Math.asin(Math.min(1, Math.sqrt(h)));
  }

  function formatMiles(mi) {
    return `${mi.toFixed(1)} mi`;
  }

  function formatDuration(seconds) {
    const total = Math.max(1, Math.round(seconds / 60));
    if (total < 60) return `${total} min`;
    const h = Math.floor(total / 60);
    const m = total % 60;
    return m ? `${h} hr ${m} min` : `${h} hr`;
  }

  function feeForMiles(mi) {
    if (mi < 10) {
      return { tier: "free", label: "Included", detail: "No travel fee under 10 miles", inRange: true };
    }
    if (mi <= 20) {
      return { tier: "mid", label: "$25", detail: "10–20 mile travel fee", inRange: true };
    }
    if (mi <= 25) {
      return { tier: "far", label: "$45", detail: "20–25 mile travel fee", inRange: true };
    }
    return { tier: "out", label: "—", detail: "Outside the 25-mile service area", inRange: false };
  }

  function formatMatchedAddress(hit) {
    const a = hit.address || {};
    const city = a.city || a.town || a.village || a.hamlet || a.county;
    const street = [a.house_number, a.road].filter(Boolean).join(" ");
    const stateZip = [a.state, a.postcode].filter(Boolean).join(" ");
    const line = [street, city, stateZip].filter(Boolean).join(", ");
    return line || hit.display_name;
  }

  function shortEndpoint(url) {
    try {
      const u = new URL(url);
      const path = u.pathname + (u.search ? "…" : "");
      return u.host + path.replace(/(.{72}).+/, "$1…");
    } catch {
      return url;
    }
  }

  function nowTime() {
    return new Date().toLocaleTimeString("en-US", {
      hour12: false,
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      timeZone: "America/Chicago",
    });
  }

  function logRequest({ url, status, ms, ok, note }) {
    if (els.logEmpty) {
      els.logEmpty.remove();
      els.logEmpty = null;
    }
    els.logClear.hidden = false;
    const li = document.createElement("li");
    const time = document.createElement("span");
    time.className = "log-time";
    time.textContent = nowTime();
    const endpoint = document.createElement("span");
    endpoint.className = "log-endpoint";
    endpoint.textContent = note ? `${shortEndpoint(url)} (${note})` : shortEndpoint(url);
    endpoint.title = url;
    const st = document.createElement("span");
    st.className = "log-status " + (ok ? "ok" : "bad");
    st.textContent = String(status);
    const timeMs = document.createElement("span");
    timeMs.className = "log-ms";
    timeMs.textContent = `${ms} ms`;
    li.append(time, endpoint, st, timeMs);
    els.log.prepend(li);
  }

  async function timedFetch(url, opts = {}) {
    const started = performance.now();
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), FETCH_TIMEOUT_MS);
    const parent = opts.signal;
    const onParentAbort = () => ctrl.abort();
    if (parent) {
      if (parent.aborted) ctrl.abort();
      else parent.addEventListener("abort", onParentAbort, { once: true });
    }
    try {
      const res = await fetch(url, {
        method: "GET",
        headers: { Accept: "application/json" },
        signal: ctrl.signal,
      });
      const ms = Math.round(performance.now() - started);
      let data = null;
      const text = await res.text();
      try {
        data = JSON.parse(text);
      } catch {
        data = null;
      }
      logRequest({ url, status: res.status, ms, ok: res.ok });
      return { ok: res.ok, status: res.status, data, ms };
    } catch (err) {
      const stale = parent && parent.aborted && err && err.name === "AbortError";
      if (!stale) {
        const ms = Math.round(performance.now() - started);
        const status = err && err.name === "AbortError" ? "timeout" : "ERR";
        logRequest({ url, status, ms, ok: false });
      }
      throw err;
    } finally {
      clearTimeout(timer);
      if (parent) parent.removeEventListener("abort", onParentAbort);
    }
  }

  async function geocode(query) {
    const wait = NOMINATIM_MIN_INTERVAL_MS - (Date.now() - lastNominatimAt);
    if (lastNominatimAt && wait > 0) {
      await new Promise((r) => setTimeout(r, wait));
    }
    lastNominatimAt = Date.now();
    const url =
      "https://nominatim.openstreetmap.org/search?format=json&q=" +
      encodeURIComponent(query) +
      "&limit=1&countrycodes=us&addressdetails=1";
    const { ok, data } = await timedFetch(url);
    if (!ok || !Array.isArray(data) || data.length === 0) return null;
    const hit = data[0];
    return {
      lat: Number(hit.lat),
      lon: Number(hit.lon),
      label: formatMatchedAddress(hit),
      raw: hit,
    };
  }

  function fallbackRoute(from, to) {
    const miles = haversineMiles(from, to);
    return {
      miles,
      seconds: (miles / FALLBACK_MPH) * 3600,
      geometry: {
        type: "LineString",
        coordinates: [
          [from.lon, from.lat],
          [to.lon, to.lat],
        ],
      },
      source: "haversine",
    };
  }

  async function route(from, to) {
    const url =
      "https://router.project-osrm.org/route/v1/driving/" +
      `${from.lon},${from.lat};${to.lon},${to.lat}` +
      "?overview=full&geometries=geojson";
    try {
      const { ok, data } = await timedFetch(url);
      if (!ok || !data || data.code !== "Ok" || !data.routes || !data.routes[0]) {
        logRequest({
          url,
          status: (data && data.code) || "no-route",
          ms: 0,
          ok: false,
          note: "using straight-line fallback",
        });
        return fallbackRoute(from, to);
      }
      const r = data.routes[0];
      return {
        miles: r.distance / METERS_PER_MILE,
        seconds: r.duration,
        geometry: r.geometry,
        source: "osrm",
      };
    } catch {
      return fallbackRoute(from, to);
    }
  }

  function pinIcon(type, label, extraClass) {
    const cls = `pin pin-${type}${extraClass ? " " + extraClass : ""}`;
    return L.divIcon({
      className: "",
      html: `<div class="${cls}">${label}</div>`,
      iconSize: [28, 28],
      iconAnchor: [14, 14],
      popupAnchor: [0, -14],
    });
  }

  function initials(name) {
    return name
      .split(" ")
      .map((p) => p[0])
      .join("")
      .slice(0, 2);
  }

  function initMap() {
    map = L.map("map", {
      scrollWheelZoom: true,
      attributionControl: true,
    }).setView([SHOP.lat, SHOP.lon], 9);

    L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
      maxZoom: 19,
      attribution:
        '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
    }).addTo(map);

    layerRadius = L.circle([SHOP.lat, SHOP.lon], {
      radius: RADIUS_MILES * METERS_PER_MILE,
      color: "#c45c26",
      weight: 2,
      fillColor: "#c45c26",
      fillOpacity: 0.08,
      dashArray: "6 8",
    }).addTo(map);

    layerShop = L.marker([SHOP.lat, SHOP.lon], {
      icon: pinIcon("shop", "W"),
      zIndexOffset: 40,
    })
      .addTo(map)
      .bindPopup(`<strong>${SHOP.name}</strong><br>${SHOP.address}`);

    layerTechs = TECHS.map((tech) =>
      L.marker([tech.lat, tech.lon], {
        icon: pinIcon("tech", initials(tech.name)),
        zIndexOffset: 20,
      })
        .addTo(map)
        .bindPopup(`<strong>${tech.name}</strong><br>Based in ${tech.base}`)
    );

    layerResults = L.layerGroup().addTo(map);

    const fitInitial = () => {
      const bounds = L.latLngBounds([[SHOP.lat, SHOP.lon], [SHOP.lat, SHOP.lon]]);
      TECHS.forEach((t) => bounds.extend([t.lat, t.lon]));
      const latDelta = RADIUS_MILES / 69;
      const lonDelta = RADIUS_MILES / (69 * Math.cos((SHOP.lat * Math.PI) / 180));
      bounds.extend([SHOP.lat - latDelta, SHOP.lon - lonDelta]);
      bounds.extend([SHOP.lat + latDelta, SHOP.lon + lonDelta]);
      map.invalidateSize();
      map.fitBounds(bounds, { padding: [28, 28], maxZoom: 10 });
    };
    map.whenReady(fitInitial);
    return new Promise((resolve) => {
      map.whenReady(() => {
        requestAnimationFrame(() => {
          fitInitial();
          resolve();
        });
      });
    });
  }

  function showError(message) {
    els.error.hidden = !message;
    els.error.textContent = message || "";
  }

  function renderResult(model) {
    els.placeholder.hidden = true;
    els.resultBody.hidden = false;
    els.resultBody.className = "result-body";
    els.resultBody.replaceChildren();

    const pill = document.createElement("p");
    pill.className = "status-pill " + (model.fee.inRange ? "in" : "out");
    pill.textContent = model.fee.inRange ? "In range" : "Out of range";
    els.resultBody.append(pill);

    const title = document.createElement("h2");
    title.textContent = model.fee.inRange
      ? "Yes — we can come to you"
      : "This address is outside our service area";
    els.resultBody.append(title);

    const matched = document.createElement("p");
    matched.className = "matched-address";
    matched.textContent = model.label;
    els.resultBody.append(matched);

    const grid = document.createElement("dl");
    grid.className = "stat-grid";

    const stats = [
      ["Driving distance", formatMiles(model.shopRoute.miles), "From our Raleigh shop"],
      ["Drive time", formatDuration(model.shopRoute.seconds), model.shopRoute.source === "osrm" ? "Typical driving time" : "Estimated, straight-line"],
      ["Travel fee", model.fee.label, model.fee.detail],
    ];

    if (model.fee.inRange && model.nearest) {
      stats.push([
        "Nearest technician",
        model.nearest.tech.name,
        `${formatDuration(model.nearest.route.seconds)} from ${model.nearest.tech.base}`,
      ]);
    }

    for (const [k, v, hint] of stats) {
      const wrap = document.createElement("div");
      wrap.className = "stat";
      const dt = document.createElement("dt");
      dt.textContent = k;
      const dd = document.createElement("dd");
      dd.append(document.createTextNode(v));
      const h = document.createElement("span");
      h.className = "hint";
      h.textContent = hint;
      dd.append(h);
      wrap.append(dt, dd);
      grid.append(wrap);
    }
    els.resultBody.append(grid);

    if (model.fee.inRange && model.nearest) {
      const block = document.createElement("div");
      block.className = "tech-block";
      const avatar = document.createElement("div");
      avatar.className = "tech-avatar";
      avatar.textContent = initials(model.nearest.tech.name);
      const copy = document.createElement("div");
      const h3 = document.createElement("h3");
      h3.textContent = model.nearest.tech.name;
      const p = document.createElement("p");
      p.textContent = `Closest technician, based in ${model.nearest.tech.base}. About ${formatDuration(model.nearest.route.seconds)} away at typical traffic.`;
      copy.append(h3, p);
      block.append(avatar, copy);
      els.resultBody.append(block);
    }

    const usedFallback =
      model.shopRoute.source === "haversine" ||
      (model.nearest && model.nearest.route.source === "haversine");
    if (usedFallback) {
      const note = document.createElement("p");
      note.className = "fallback-note";
      note.textContent =
        "Driving directions were unavailable, so distance and time use a straight-line estimate at 30 mph.";
      els.resultBody.append(note);
    }
  }

  function drawResult(model) {
    layerResults.clearLayers();

    const visit = L.marker([model.lat, model.lon], {
      icon: pinIcon("visit", "You"),
      zIndexOffset: 60,
    }).bindPopup(`<strong>Your address</strong><br>${model.label}`);
    layerResults.addLayer(visit);

    const routeToDraw = model.fee.inRange && model.nearest ? model.nearest.route : model.shopRoute;
    if (routeToDraw && routeToDraw.geometry && routeToDraw.geometry.coordinates) {
      const latlngs = routeToDraw.geometry.coordinates.map(([lng, lat]) => [lat, lng]);
      const line = L.polyline(latlngs, {
        color: routeToDraw.source === "osrm" ? "#c45c26" : "#9a5b12",
        weight: 4,
        opacity: 0.9,
        dashArray: routeToDraw.source === "osrm" ? null : "6 8",
      });
      layerResults.addLayer(line);
    }

    layerTechs.forEach((marker, i) => {
      const tech = TECHS[i];
      const isNearest = model.nearest && model.nearest.tech.id === tech.id && model.fee.inRange;
      marker.setIcon(pinIcon("tech", initials(tech.name), isNearest ? "is-nearest" : ""));
      marker.setZIndexOffset(isNearest ? 50 : 20);
    });

    const bounds = L.latLngBounds([
      [SHOP.lat, SHOP.lon],
      [model.lat, model.lon],
    ]);
    if (model.nearest && model.fee.inRange) {
      bounds.extend([model.nearest.tech.lat, model.nearest.tech.lon]);
    }
    map.fitBounds(bounds, { padding: [36, 36], maxZoom: 12 });
  }

  function formatPhoton(props) {
    const city = props.city || props.town || props.village || props.district;
    const street = [props.housenumber, props.street].filter(Boolean).join(" ");
    const stateZip = [props.state, props.postcode].filter(Boolean).join(" ");
    const line = [street || props.name, city, stateZip].filter(Boolean).join(", ");
    const title = props.name && street && props.name !== street ? props.name : "";
    return { title, line: line || props.name || "Suggested address" };
  }

  let suggestTimer = 0;
  let suggestCtrl = null;
  let suggestItems = [];
  let suggestIndex = -1;

  function hideSuggestions() {
    if (suggestCtrl) {
      suggestCtrl.abort();
      suggestCtrl = null;
    }
    suggestItems = [];
    suggestIndex = -1;
    if (els.suggest) {
      els.suggest.replaceChildren();
      els.suggest.hidden = true;
    }
    if (els.input) {
      els.input.setAttribute("aria-expanded", "false");
      els.input.removeAttribute("aria-activedescendant");
    }
  }

  function highlightSuggestion(i) {
    const opts = els.suggest ? els.suggest.querySelectorAll('[role="option"]') : [];
    suggestIndex = i;
    opts.forEach((opt, idx) => {
      const on = idx === i;
      opt.setAttribute("aria-selected", on ? "true" : "false");
      if (on) {
        els.input.setAttribute("aria-activedescendant", opt.id);
        opt.scrollIntoView({ block: "nearest" });
      }
    });
    if (i < 0) els.input.removeAttribute("aria-activedescendant");
  }

  function renderSuggestions(items) {
    suggestItems = items;
    suggestIndex = -1;
    els.suggest.replaceChildren();
    if (!items.length) {
      hideSuggestions();
      return;
    }
    items.forEach((item, i) => {
      const li = document.createElement("li");
      li.id = "address-opt-" + i;
      li.setAttribute("role", "option");
      li.setAttribute("aria-selected", "false");
      if (item.title) {
        const name = document.createElement("span");
        name.className = "sug-name";
        name.textContent = item.title;
        const line = document.createElement("span");
        line.className = "sug-line";
        line.textContent = item.line;
        li.append(name, line);
      } else {
        li.textContent = item.line;
      }
      li.addEventListener("mousedown", (e) => {
        e.preventDefault();
        chooseSuggestion(item);
      });
      els.suggest.append(li);
    });
    els.suggest.hidden = false;
    els.input.setAttribute("aria-expanded", "true");
  }

  function chooseSuggestion(item) {
    els.input.value = item.line;
    hideSuggestions();
    lookup(item.line, { place: { lat: item.lat, lon: item.lon, label: item.line } });
  }

  async function fetchSuggestions(query) {
    if (suggestCtrl) suggestCtrl.abort();
    suggestCtrl = new AbortController();
    const url =
      "https://photon.komoot.io/api/?q=" +
      encodeURIComponent(query) +
      "&limit=5&lat=" +
      SHOP.lat +
      "&lon=" +
      SHOP.lon +
      "&lang=en";
    try {
      const { ok, data } = await timedFetch(url, { signal: suggestCtrl.signal });
      if (!ok || !data || !Array.isArray(data.features)) {
        hideSuggestions();
        return;
      }
      const items = data.features
        .map((f) => {
          const coords = f.geometry && f.geometry.coordinates;
          if (!coords || coords.length < 2) return null;
          const formatted = formatPhoton(f.properties || {});
          return { lat: Number(coords[1]), lon: Number(coords[0]), ...formatted };
        })
        .filter(Boolean);
      renderSuggestions(items);
    } catch (err) {
      if (err && err.name === "AbortError") return;
      hideSuggestions();
    }
  }

  function scheduleSuggestions(query) {
    const q = (query || "").trim();
    clearTimeout(suggestTimer);
    if (q.length < SUGGEST_MIN_CHARS) {
      hideSuggestions();
      return;
    }
    suggestTimer = setTimeout(() => fetchSuggestions(q), SUGGEST_DEBOUNCE_MS);
  }

  async function lookup(query, { fromChip, place: given } = {}) {
    const q = (query || "").trim();
    if (!q && !given) {
      showError("Enter a street address to check the service area.");
      return;
    }
    if (inflight) return;
    inflight = true;
    document.body.dataset.ready = "pending";
    els.submit.disabled = true;
    els.submit.textContent = "Checking…";
    showError("");
    hideSuggestions();
    els.chips.forEach((c) => c.classList.toggle("is-active", c.dataset.address.toLowerCase() === q.toLowerCase()));

    try {
      const place = given || (await geocode(q));
      if (!place) {
        showError("We couldn’t find that address. Try a full street address with city and state.");
        document.body.dataset.ready = "not-found";
        return;
      }

      const origins = [{ kind: "shop", point: SHOP }, ...TECHS.map((tech) => ({ kind: "tech", tech, point: tech }))];
      const routes = await Promise.all(origins.map((o) => route(o.point, place).then((r) => ({ ...o, route: r }))));
      const shopRoute = routes.find((r) => r.kind === "shop").route;
      const techRoutes = routes.filter((r) => r.kind === "tech");
      techRoutes.sort((a, b) => a.route.seconds - b.route.seconds);
      const nearest = techRoutes[0];
      const fee = feeForMiles(shopRoute.miles);

      const model = {
        ...place,
        shopRoute,
        nearest,
        fee,
      };
      renderResult(model);
      drawResult(model);
      document.body.dataset.ready = "ok";
    } catch (err) {
      showError("Something went wrong reaching the mapping services. Please try again in a moment.");
      document.body.dataset.ready = "error";
      console.error(err);
    } finally {
      inflight = false;
      els.submit.disabled = false;
      els.submit.textContent = "Check address";
    }
  }

  async function init() {
    const mapReady = initMap();

    els.form.addEventListener("submit", (e) => {
      e.preventDefault();
      hideSuggestions();
      lookup(els.input.value);
    });

    els.input.addEventListener("input", () => scheduleSuggestions(els.input.value));
    els.input.addEventListener("keydown", (e) => {
      if (els.suggest.hidden && e.key !== "ArrowDown") return;
      if (e.key === "ArrowDown") {
        e.preventDefault();
        if (els.suggest.hidden && els.input.value.trim().length >= SUGGEST_MIN_CHARS) {
          scheduleSuggestions(els.input.value);
          return;
        }
        highlightSuggestion(Math.min(suggestItems.length - 1, suggestIndex + 1));
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        highlightSuggestion(Math.max(0, suggestIndex <= 0 ? 0 : suggestIndex - 1));
      } else if (e.key === "Enter" && suggestIndex >= 0 && suggestItems[suggestIndex]) {
        e.preventDefault();
        chooseSuggestion(suggestItems[suggestIndex]);
      } else if (e.key === "Escape") {
        e.preventDefault();
        hideSuggestions();
      }
    });
    els.input.addEventListener("blur", () => {
      setTimeout(() => hideSuggestions(), 120);
    });

    els.chips.forEach((chip) => {
      chip.addEventListener("click", () => {
        hideSuggestions();
        els.input.value = chip.dataset.address;
        els.input.focus();
        lookup(chip.dataset.address, { fromChip: true });
      });
    });

    els.logClear.addEventListener("click", () => {
      els.log.replaceChildren();
      const empty = document.createElement("li");
      empty.className = "log-empty";
      empty.id = "log-empty";
      empty.textContent = "No requests yet. Check an address to see Photon, Nominatim, and OSRM calls here.";
      els.log.append(empty);
      els.logEmpty = empty;
      els.logClear.hidden = true;
    });

    await mapReady;
    const params = new URLSearchParams(location.search);
    const preset = params.get("address");
    if (preset) {
      els.input.value = preset;
      lookup(preset);
    }
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
