import { ticketTypeLabel, formatStamp, friendlyError, totalRemaining, totalCapacity } from "./shared.js";
import { EVENT } from "./config.js";
import { createDb } from "./shared.js";

const db = createDb();
const video = document.getElementById("camera");
const camHint = document.getElementById("cam-hint");
const startBtn = document.getElementById("start-camera");
const stopBtn = document.getElementById("stop-camera");
const form = document.getElementById("code-form");
const resultEl = document.getElementById("checkin-result");
const listEl = document.getElementById("checkin-list");
const countEl = document.getElementById("checkin-count");
const seatsLive = document.getElementById("seats-live");

let stream = null;
let scanning = false;
let lastScan = "";
let lastScanAt = 0;
let frame = 0;

function showResult(kind, title, detail) {
  resultEl.hidden = false;
  resultEl.className = `checkin-result ${kind === "ok" ? "is-ok" : "is-error"}`;
  resultEl.innerHTML = `<p class="step-title">${title}</p><p class="step-meta">${detail}</p>`;
}

function renderList(rows) {
  if (!listEl) return;
  if (!rows || !rows.length) {
    listEl.innerHTML = "<li>No check-ins yet. Seed tickets and live scans will show ticket numbers only — no names.</li>";
    return;
  }
  listEl.innerHTML = rows.map((row) => {
    const when = formatStamp(row.checked_in_at);
    return `<li><span>${ticketTypeLabel(row.ticket_type)}</span><span class="ticket-number">${row.ticket_number}</span><span class="when">${when}</span></li>`;
  }).join("");
}

async function loadList() {
  const { data, error } = await db.rpc("list_event_checkins");
  if (error) {
    console.warn(error);
    return;
  }
  renderList(data);
}

async function loadStats() {
  const { data } = await db.from("event_stats").select("*").eq("event_id", EVENT.id).maybeSingle();
  if (!data) return;
  if (countEl) countEl.textContent = String(data.checked_in ?? 0);
  if (seatsLive) {
    seatsLive.textContent = `${totalRemaining(data)} seats remaining of ${totalCapacity(data)}. ${data.checked_in} checked in.`;
  }
}

async function checkIn(code) {
  const value = String(code || "").trim();
  if (!value) {
    showResult("error", "Missing code", "Scan a ticket QR or type a ticket number.");
    return;
  }
  const { data, error } = await db.rpc("check_in_ticket", { p_code: value });
  if (error) {
    showResult("error", "Could not check in", friendlyError(error));
    return;
  }
  if (data && data.ok) {
    showResult(
      "ok",
      `Welcome, ${data.display_name}`,
      `${ticketTypeLabel(data.ticket_type)} · ${data.ticket_number} is checked in.`
    );
    await Promise.all([loadList(), loadStats()]);
    return;
  }
  if (data && data.error === "already_checked_in") {
    showResult("error", "Already checked in", data.message || "This ticket was already checked in.");
    return;
  }
  showResult("error", "Invalid ticket", (data && data.message) || "That code is not a valid Copperline ticket.");
}

async function detectFrame() {
  if (!scanning) return;
  try {
    if ("BarcodeDetector" in window) {
      if (!detectFrame.detector) {
        detectFrame.detector = new BarcodeDetector({ formats: ["qr_code"] });
      }
      const codes = await detectFrame.detector.detect(video);
      if (codes && codes[0] && codes[0].rawValue) {
        maybeScan(codes[0].rawValue);
      }
    } else if (typeof window.jsQR === "function") {
      const canvas = detectFrame.canvas || (detectFrame.canvas = document.createElement("canvas"));
      const w = video.videoWidth;
      const h = video.videoHeight;
      if (w && h) {
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext("2d", { willReadFrequently: true });
        ctx.drawImage(video, 0, 0, w, h);
        const image = ctx.getImageData(0, 0, w, h);
        const code = window.jsQR(image.data, w, h, { inversionAttempts: "dontInvert" });
        if (code && code.data) maybeScan(code.data);
      }
    }
  } catch (err) {
    // Keep the loop running if a single frame fails.
  }
  frame = requestAnimationFrame(detectFrame);
}

function maybeScan(value) {
  const now = Date.now();
  if (value === lastScan && now - lastScanAt < 4000) return;
  lastScan = value;
  lastScanAt = now;
  checkIn(value);
}

async function startCamera() {
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    camHint.textContent = "Camera access is not available in this browser. Type the ticket number instead.";
    return;
  }
  try {
    stream = await navigator.mediaDevices.getUserMedia({
      audio: false,
      video: { facingMode: { ideal: "environment" } },
    });
    video.srcObject = stream;
    await video.play();
    scanning = true;
    startBtn.hidden = true;
    stopBtn.hidden = false;
    camHint.textContent = "Point the camera at a ticket QR. You can also type the ticket number.";
    frame = requestAnimationFrame(detectFrame);
  } catch (err) {
    camHint.textContent = "Camera permission was denied. Type the ticket number instead.";
  }
}

function stopCamera() {
  scanning = false;
  cancelAnimationFrame(frame);
  if (stream) {
    stream.getTracks().forEach((track) => track.stop());
    stream = null;
  }
  video.srcObject = null;
  startBtn.hidden = false;
  stopBtn.hidden = true;
  camHint.textContent = "Camera is off.";
}

startBtn.addEventListener("click", startCamera);
stopBtn.addEventListener("click", stopCamera);
window.addEventListener("pagehide", stopCamera);

form.addEventListener("submit", (event) => {
  event.preventDefault();
  const input = form.code;
  checkIn(input.value);
});

await Promise.all([loadList(), loadStats()]);

db.channel("copperline-checkin-stats")
  .on(
    "postgres_changes",
    { event: "*", schema: "public", table: "event_stats", filter: "event_id=eq.copperline-2027" },
    () => {
      loadList();
      loadStats();
    }
  )
  .subscribe();
