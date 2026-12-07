import {
  createDb,
  excerpt,
  formatDate,
  prefersReducedMotion,
} from "./shared.js";

const db = createDb();
const AUTO_MS = 6000;

const els = {
  empty: document.getElementById("empty-state"),
  carousel: document.getElementById("carousel"),
  track: document.getElementById("carousel-track"),
  dots: document.getElementById("carousel-dots"),
  prev: document.getElementById("carousel-prev"),
  next: document.getElementById("carousel-next"),
  pause: document.getElementById("carousel-pause"),
  status: document.getElementById("carousel-status"),
  live: document.getElementById("jobs-live"),
};

let jobs = [];
let current = 0;
let timer = null;
let paused = false;
let hoverPaused = false;
const reduced = prefersReducedMotion();

function announce(text, polite = true) {
  const node = polite ? els.status : els.live;
  if (!node) return;
  node.textContent = "";
  requestAnimationFrame(() => { node.textContent = text; });
}

function renderJobs() {
  const has = jobs.length > 0;
  els.empty.hidden = has;
  els.carousel.hidden = !has;
  if (!has) {
    els.track.innerHTML = "";
    els.dots.innerHTML = "";
    stopAuto();
    return;
  }

  els.track.replaceChildren(...jobs.map((job, i) => {
    const li = document.createElement("li");
    li.className = "slide" + (job._flash ? " is-flash" : "");
    li.id = `job-${job.id}`;
    li.dataset.id = job.id;
    li.setAttribute("role", "group");
    li.setAttribute("aria-roledescription", "slide");
    li.setAttribute("aria-label", `${i + 1} of ${jobs.length}`);

    const card = document.createElement("article");
    card.className = "job-card" + (job._flash ? " is-new" : "");

    const date = document.createElement("p");
    date.className = "job-date";
    date.textContent = formatDate(job.completed_on) || "Recently completed";

    const title = document.createElement("h3");
    title.className = "job-appliance";
    title.textContent = job.appliance_type;

    const model = document.createElement("p");
    model.className = "job-model";
    const label = document.createElement("span");
    label.className = "label";
    label.textContent = "Model";
    model.append(label, document.createTextNode(job.model_number));

    const notes = document.createElement("p");
    notes.className = "job-notes";
    notes.textContent = excerpt(job.notes);

    const tech = document.createElement("p");
    tech.className = "job-tech";
    tech.textContent = `Completed by ${job.employee}`;

    card.append(date, title, model, notes, tech);
    li.append(card);
    return li;
  }));

  els.dots.replaceChildren(...jobs.map((job, i) => {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "dot";
    btn.setAttribute("aria-label", `Go to job ${i + 1} of ${jobs.length}: ${job.appliance_type}`);
    if (i === current) btn.setAttribute("aria-current", "true");
    btn.addEventListener("click", () => goTo(i, { user: true }));
    return btn;
  }));

  // Keep current in range after a live insert at the front.
  current = Math.max(0, Math.min(current, jobs.length - 1));
  updateControls();
  if (!reduced && !paused) startAuto();
}

function slideWidth() {
  const slide = els.track.querySelector(".slide");
  if (!slide) return els.track.clientWidth;
  const styles = getComputedStyle(els.track);
  const gap = parseFloat(styles.columnGap || styles.gap || "0") || 0;
  return slide.getBoundingClientRect().width + gap;
}

function indexFromScroll() {
  const w = slideWidth();
  if (!w) return 0;
  return Math.max(0, Math.min(jobs.length - 1, Math.round(els.track.scrollLeft / w)));
}

function goTo(index, { user = false, instant = false } = {}) {
  if (!jobs.length) return;
  current = (index + jobs.length) % jobs.length;
  const left = current * slideWidth();
  const behavior = instant || reduced ? "auto" : "smooth";
  els.track.scrollTo({ left, behavior });
  updateControls();
  if (user) {
    announce(`Showing job ${current + 1} of ${jobs.length}.`);
    restartAuto();
  }
}

function updateControls() {
  const dots = els.dots.querySelectorAll(".dot");
  dots.forEach((dot, i) => {
    if (i === current) dot.setAttribute("aria-current", "true");
    else dot.removeAttribute("aria-current");
  });
  // Looping controls stay enabled when there are 2+ jobs.
  const many = jobs.length > 1;
  els.prev.disabled = !many;
  els.next.disabled = !many;
}

function startAuto() {
  stopAuto();
  if (reduced || paused || hoverPaused || jobs.length < 2) return;
  timer = setInterval(() => goTo(current + 1), AUTO_MS);
}

function stopAuto() {
  if (timer) {
    clearInterval(timer);
    timer = null;
  }
}

function restartAuto() {
  if (!paused && !hoverPaused) startAuto();
}

function setPaused(next) {
  paused = next;
  els.pause.textContent = paused ? "Play" : "Pause";
  els.pause.setAttribute("aria-label", paused ? "Play slideshow" : "Pause slideshow");
  if (paused) stopAuto();
  else startAuto();
}

function formatStamp(iso) {
  if (!iso) return "";
  try {
    return new Date(iso).toLocaleString("en-US", {
      timeZone: "America/Chicago",
      month: "short",
      day: "numeric",
      hour: "numeric",
      minute: "2-digit",
    });
  } catch {
    return "";
  }
}

function onCompletedJob(job, { source }) {
  if (!job || job.status !== "completed") return;
  const existing = jobs.findIndex((j) => j.id === job.id);
  const alreadyOnBoard = existing >= 0;

  if (alreadyOnBoard) {
    const prev = jobs[existing];
    jobs[existing] = { ...prev, ...job, _flash: prev._flash };
    runAutomationLog(job);
    return;
  }

  const flashJob = { ...job, _flash: true };
  jobs.unshift(flashJob);
  current = 0;
  // Newest completed first, then by date.
  jobs.sort((a, b) => {
    const da = String(b.completed_on || "");
    const db_ = String(a.completed_on || "");
    if (da !== db_) return da.localeCompare(db_);
    return String(b.created_at || "").localeCompare(String(a.created_at || ""));
  });
  current = Math.max(0, jobs.findIndex((j) => j.id === job.id));
  renderJobs();
  requestAnimationFrame(() => goTo(current, { instant: true }));
  runAutomationLog(job);
  const who = job.appliance_type || "A job";
  announce(`${who} repair by ${job.employee} is now on the board.`, false);
  setTimeout(() => {
    jobs.forEach((j) => { if (j.id === job.id) j._flash = false; });
    const card = els.track.querySelector(`[data-id="${job.id}"] .job-card`);
    if (card) card.classList.remove("is-new");
  }, 4000);
  void source;
}

const autoSteps = document.querySelectorAll("[data-step]");

function setStep(el, state, flag, meta) {
  el.classList.remove("is-done", "is-ready", "is-idle", "is-skipped");
  if (state) el.classList.add(state);
  const flagEl = el.querySelector(".step-flag");
  const metaEl = el.querySelector(".step-meta");
  if (flagEl) flagEl.textContent = flag;
  if (metaEl && meta) metaEl.textContent = meta;
}

function resetLogIdle() {
  autoSteps.forEach((el) => {
    const n = el.getAttribute("data-step");
    if (n === "3" || n === "4") {
      setStep(el, "is-ready", "Zap on", el.dataset.idleMeta);
    } else {
      setStep(el, "is-idle", "Waiting", el.dataset.idleMeta);
    }
  });
}

function applyNotifySteps(job, s3, s4, delay) {
  const stamp = formatStamp(job.sheet_logged_at);
  const when = stamp ? ` at ${stamp} CT` : "";
  if (job.notify_status === "sent") {
    const light3 = () => setStep(s3, "is-done", "Logged to sheet", `Logged to the Repair Log sheet${when}.`);
    const light4 = () => setStep(s4, "is-done", "Email triggered", `The live Zap was triggered to email the stand-in customer${when}.`);
    if (delay) {
      setTimeout(light3, delay);
      setTimeout(light4, delay * 2);
    } else {
      light3();
      light4();
    }
    return;
  }
  if (job.notify_status === "skipped_rate_limit") {
    setStep(s3, "is-skipped", "Skipped", "Skipped — the hourly notification cap was reached. This job was not logged to the sheet, so no email was sent.");
    setStep(s4, "is-skipped", "Skipped", "No email was triggered because the sheet row was not sent.");
    return;
  }
  setStep(s3, "is-ready", "Waiting", "Waiting for the server-side sheet append…");
  setStep(s4, "is-ready", "Waiting", "The email sends after the sheet row is added.");
}

function runAutomationLog(job) {
  const label = `${job.appliance_type} · ${job.model_number}`;
  const delay = reduced ? 0 : 350;
  resetLogIdle();
  const s1 = document.querySelector('[data-step="1"]');
  const s2 = document.querySelector('[data-step="2"]');
  const s3 = document.querySelector('[data-step="3"]');
  const s4 = document.querySelector('[data-step="4"]');
  setStep(s1, "is-done", "Done", `Recorded ${label}.`);
  const light2 = () => setStep(s2, "is-done", "Done", "The public slideshow added this completed job.");
  if (delay) setTimeout(light2, delay);
  else light2();
  applyNotifySteps(job, s3, s4, delay);
}

async function loadJobs() {
  const { data, error } = await db
    .from("repair_jobs")
    .select("id, employee, appliance_type, model_number, notes, completed_on, status, created_at, notify_status, sheet_logged_at")
    .eq("status", "completed")
    .order("completed_on", { ascending: false })
    .order("created_at", { ascending: false });
  if (error) {
    els.empty.hidden = false;
    els.empty.querySelector("p").textContent =
      "The job board could not be loaded right now. Please refresh in a moment.";
    return;
  }
  jobs = data || [];
  current = 0;
  renderJobs();
}

function subscribe() {
  db.channel("repair-jobs-public")
    .on(
      "postgres_changes",
      { event: "INSERT", schema: "public", table: "repair_jobs" },
      (payload) => {
        if (payload.new && payload.new.status === "completed") {
          onCompletedJob(payload.new, { source: "insert" });
        }
      },
    )
    .on(
      "postgres_changes",
      { event: "UPDATE", schema: "public", table: "repair_jobs" },
      (payload) => {
        const job = payload.new;
        if (!job) return;
        if (job.status === "completed") onCompletedJob(job, { source: "update" });
        if (job.status === "in_progress") {
          jobs = jobs.filter((j) => j.id !== job.id);
          renderJobs();
        }
      },
    )
    .subscribe();
}

function initCarousel() {
  els.prev.addEventListener("click", () => goTo(current - 1, { user: true }));
  els.next.addEventListener("click", () => goTo(current + 1, { user: true }));
  els.pause.addEventListener("click", () => setPaused(!paused));

  els.carousel.addEventListener("mouseenter", () => {
    hoverPaused = true;
    stopAuto();
  });
  els.carousel.addEventListener("mouseleave", () => {
    hoverPaused = false;
    restartAuto();
  });
  els.carousel.addEventListener("focusin", () => {
    hoverPaused = true;
    stopAuto();
  });
  els.carousel.addEventListener("focusout", (e) => {
    if (!els.carousel.contains(e.relatedTarget)) {
      hoverPaused = false;
      restartAuto();
    }
  });

  els.track.addEventListener("keydown", (e) => {
    if (e.key === "ArrowRight") {
      e.preventDefault();
      goTo(current + 1, { user: true });
    } else if (e.key === "ArrowLeft") {
      e.preventDefault();
      goTo(current - 1, { user: true });
    }
  });

  let scrollTick = null;
  els.track.addEventListener("scroll", () => {
    if (scrollTick) cancelAnimationFrame(scrollTick);
    scrollTick = requestAnimationFrame(() => {
      const next = indexFromScroll();
      if (next !== current) {
        current = next;
        updateControls();
      }
    });
  }, { passive: true });

  if (reduced) {
    paused = true;
    els.pause.textContent = "Play";
    els.pause.setAttribute("aria-label", "Play slideshow");
  }

  document.addEventListener("visibilitychange", () => {
    if (document.hidden) stopAuto();
    else restartAuto();
  });
}

resetLogIdle();
initCarousel();
loadJobs();
subscribe();
