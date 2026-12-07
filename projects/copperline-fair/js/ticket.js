import { EVENT } from "./config.js";
import {
  createDb,
  ticketTypeLabel,
  ticketUrl,
  eventDateLabel,
  friendlyError,
  formatStamp,
  setAutoStep,
  pollSendStatus,
} from "./shared.js";

const db = createDb();
const params = new URLSearchParams(window.location.search);
const token = (params.get("t") || "").trim();
const statusEl = document.getElementById("ticket-status");
const card = document.getElementById("ticket-card");
const qrCanvas = document.getElementById("ticket-qr");

function getQr() {
  if (typeof window.qrcode !== "function") {
    throw new Error("QR library is still loading. Try again in a moment.");
  }
  return window.qrcode;
}

function qrDataUrl(text, cell = 6) {
  const qr = getQr()(0, "M");
  qr.addData(text, "Byte");
  qr.make();
  const count = qr.getModuleCount();
  const canvas = document.createElement("canvas");
  const size = count * cell;
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, size, size);
  ctx.fillStyle = "#1b2430";
  for (let r = 0; r < count; r += 1) {
    for (let c = 0; c < count; c += 1) {
      if (qr.isDark(r, c)) ctx.fillRect(c * cell, r * cell, cell, cell);
    }
  }
  return { canvas, dataUrl: canvas.toDataURL("image/png") };
}

function drawQr(canvas, text) {
  const { canvas: src } = qrDataUrl(text, 6);
  canvas.width = src.width;
  canvas.height = src.height;
  canvas.getContext("2d").drawImage(src, 0, 0);
}

function fillTicket(ticket) {
  document.getElementById("t-name").textContent = ticket.display_name;
  document.getElementById("t-type").textContent = ticketTypeLabel(ticket.ticket_type);
  document.getElementById("t-number").textContent = ticket.ticket_number;
  document.getElementById("t-date").textContent = `${eventDateLabel()} · 10:00am–6:00pm`;
  document.getElementById("t-venue").textContent = `${EVENT.venue}, ${EVENT.address}`;
  const interestRow = document.getElementById("t-interest-row");
  if (ticket.interest) {
    document.getElementById("t-interest").textContent = ticket.interest;
    interestRow.hidden = false;
  } else if (interestRow) {
    interestRow.hidden = true;
  }
  const check = document.getElementById("t-checkin");
  if (ticket.status === "checked_in") {
    check.hidden = false;
    check.textContent = `Checked in ${formatStamp(ticket.checked_in_at)}.`;
  } else if (check) {
    check.hidden = true;
  }
  drawQr(qrCanvas, ticket.ticket_token);
  card.hidden = false;
}

function downloadPng(ticket) {
  const qr = qrDataUrl(ticket.ticket_token, 8);
  const canvas = document.createElement("canvas");
  const w = 1080;
  const h = 1080;
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "#f1efe8";
  ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = "#1b2430";
  ctx.fillRect(0, 0, w, 220);
  ctx.fillStyle = "#7ed8c8";
  ctx.font = "600 28px Sora, sans-serif";
  ctx.fillText("COPPERLINE MAKERS FAIR", 80, 90);
  ctx.fillStyle = "#f1efe8";
  ctx.font = "700 64px Syne, sans-serif";
  ctx.fillText("Your ticket", 80, 165);
  ctx.fillStyle = "#1b2430";
  ctx.font = "700 72px Syne, sans-serif";
  ctx.fillText(ticket.display_name, 80, 340);
  ctx.font = "500 36px Sora, sans-serif";
  ctx.fillStyle = "#155750";
  ctx.fillText(ticketTypeLabel(ticket.ticket_type), 80, 400);
  ctx.fillStyle = "#1b2430";
  ctx.font = "600 40px 'JetBrains Mono', monospace";
  ctx.fillText(ticket.ticket_number, 80, 470);
  ctx.font = "400 28px Sora, sans-serif";
  ctx.fillStyle = "#4b5563";
  ctx.fillText(`${eventDateLabel()}  ·  10:00am–6:00pm`, 80, 540);
  ctx.fillText(`${EVENT.venue}, ${EVENT.address}`, 80, 585);
  const qrSize = 360;
  const qrX = (w - qrSize) / 2;
  const qrY = 640;
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(qrX - 20, qrY - 20, qrSize + 40, qrSize + 40);
  ctx.drawImage(qr.canvas, qrX, qrY, qrSize, qrSize);
  const a = document.createElement("a");
  a.href = canvas.toDataURL("image/png");
  a.download = `${ticket.ticket_number}.png`;
  a.click();
}

function downloadIcs() {
  const ics = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Copperline Makers Fair//EN",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    "BEGIN:VEVENT",
    `UID:${EVENT.id}@copperlinefair.example`,
    `DTSTAMP:${EVENT.startUtc}`,
    `DTSTART:${EVENT.startUtc}`,
    `DTEND:${EVENT.endUtc}`,
    "SUMMARY:Copperline Makers Fair",
    `LOCATION:${EVENT.venue}\\, ${EVENT.address}`,
    `DESCRIPTION:A fictional makers fair — portfolio demonstration. ${EVENT.ticketPage}`,
    `URL:${EVENT.ticketPage.replace("/ticket.html", "/")}`,
    "END:VEVENT",
    "END:VCALENDAR",
  ].join("\r\n");
  const blob = new Blob([ics], { type: "text/calendar;charset=utf-8" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = "copperline-makers-fair.ics";
  a.click();
  URL.revokeObjectURL(a.href);
}

if (!token) {
  statusEl.className = "form-message is-error";
  statusEl.textContent = "This ticket link is missing its code. Register on the event page to get a new ticket.";
} else {
  statusEl.textContent = "Loading your ticket…";
  const { data, error } = await db.rpc("get_event_ticket", { p_token: token });
  if (error || !data || !data.ok) {
    statusEl.className = "form-message is-error";
    statusEl.textContent = friendlyError(error || "That ticket could not be found.");
  } else {
    statusEl.textContent = "";
    fillTicket(data);
    setAutoStep(1, "is-done", `${data.display_name} registered for a ${ticketTypeLabel(data.ticket_type)} ticket.`, "Done");
    setAutoStep(2, "is-done", `Ticket ${data.ticket_number} was issued with a QR code.`, "Ticket issued");
    pollSendStatus(db, token, { attempts: 8, delayMs: 1200 });
    document.getElementById("download-png").addEventListener("click", () => downloadPng(data));
    document.getElementById("download-ics").addEventListener("click", downloadIcs);
  }
}
