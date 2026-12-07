import { db, escapeHtml, scoreClass, callFunction, loadLookups, questionResultsHtml, transcriptHtml } from "./shared.js";

const repSelect = document.getElementById("rep-select");
const startBtn = document.getElementById("start-btn");
const endBtn = document.getElementById("end-btn");
const form = document.getElementById("chat-form");
const input = document.getElementById("chat-input");
const sendBtn = document.getElementById("send-btn");
const chat = document.getElementById("chat");
const statusEl = document.getElementById("rp-status");
const customerEl = document.getElementById("rp-customer");
const checklist = document.getElementById("rp-checklist");
const resultEl = document.getElementById("rp-result");
const setupEl = document.getElementById("rp-setup");

let lookups = { reps: [], questions: [] };
let roleplayId = null;
let turns = [];
let busy = false;

function setStatus(text) { statusEl.textContent = text; }

function renderChat(extraTyping) {
  chat.innerHTML = turns.map((t) => {
    const who = t.speaker === "Customer" ? "customer" : "rep";
    return `<div class="bubble ${who}"><span class="who">${who === "rep" ? "You (rep)" : "Customer"}</span>${escapeHtml(t.text)}</div>`;
  }).join("") + (extraTyping ? `<div class="bubble customer typing">Customer is typing…</div>` : "");
  chat.scrollTop = chat.scrollHeight;
}

function setActive(active) {
  input.disabled = !active;
  sendBtn.disabled = !active;
  endBtn.disabled = !active;
  startBtn.disabled = active;
  repSelect.disabled = active;
}

startBtn.addEventListener("click", async () => {
  startBtn.disabled = true;
  resultEl.hidden = true;
  setStatus("Starting a practice call…");
  try {
    const res = await callFunction("roleplay_start", { rep_code: repSelect.value });
    roleplayId = res.roleplay_id;
    turns = res.turns || [];
    customerEl.textContent = `Customer: ${res.customer_label} (played by Gemini) · You are the rep, ${res.rep.display_name}`;
    renderChat();
    setActive(true);
    setStatus("The customer picked up. Introduce yourself and work through the questionnaire.");
    input.focus();
  } catch (err) {
    setStatus(err.message);
    startBtn.disabled = false;
  }
});

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (!roleplayId || busy) return;
  const message = input.value.trim();
  if (!message) return;
  busy = true;
  sendBtn.disabled = true;
  turns = [...turns, { speaker: "Rep", text: message }];
  input.value = "";
  renderChat(true);
  try {
    const res = await callFunction("roleplay_turn", { roleplay_id: roleplayId, message });
    turns = res.turns || turns;
    renderChat();
  } catch (err) {
    turns = turns.slice(0, -1);
    input.value = message;
    renderChat();
    setStatus(err.message);
  } finally {
    busy = false;
    sendBtn.disabled = false;
    input.focus();
  }
});

input.addEventListener("keydown", (event) => {
  if (event.key === "Enter" && !event.shiftKey) {
    event.preventDefault();
    form.requestSubmit();
  }
});

endBtn.addEventListener("click", async () => {
  if (!roleplayId) return;
  endBtn.disabled = true;
  setStatus("Saving the transcript and grading it with Gemini…");
  try {
    const res = await callFunction("roleplay_end", { roleplay_id: roleplayId });
    setActive(false);
    roleplayId = null;
    if (res.graded && res.graded.ok) {
      setStatus(`Call ${res.call_code} graded: ${res.graded.score}%.`);
    } else if (res.graded && res.graded.error === "demo_limit") {
      setStatus(`Call ${res.call_code} was saved, but grading hit the demo limit for now.`);
    } else {
      setStatus(`Call ${res.call_code} was saved, but grading did not finish.`);
    }
    await showResult(res.transcript_id);
  } catch (err) {
    setStatus(err.message);
    endBtn.disabled = false;
  }
});

async function showResult(transcriptId) {
  const { data: t } = await db
    .from("callqa_transcripts")
    .select("*, callqa_reports(*, callqa_report_items(*))")
    .eq("id", transcriptId)
    .maybeSingle();
  if (!t) return;
  const report = Array.isArray(t.callqa_reports) ? t.callqa_reports[0] : t.callqa_reports;
  if (!report) {
    resultEl.hidden = false;
    resultEl.innerHTML = `<h2>Your call was saved</h2><p><a href="report.html?call=${encodeURIComponent(t.call_code)}">Open ${escapeHtml(t.call_code)}</a></p>`;
    return;
  }
  const items = [...report.callqa_report_items].sort((a, b) => a.question_code.localeCompare(b.question_code, undefined, { numeric: true }));
  resultEl.hidden = false;
  resultEl.innerHTML = `<div class="q-head"><h2>Your report · ${escapeHtml(t.call_code)}</h2><span class="score-pill ${scoreClass(report.overall_score)}">${report.overall_score}%</span></div>
    ${report.summary ? `<p class="lede">${escapeHtml(report.summary)}</p>` : ""}
    <ul class="q-results">${questionResultsHtml(items, lookups.questions)}</ul>
    ${report.coaching_note ? `<div class="coaching"><h3>Coaching note</h3><p>${escapeHtml(report.coaching_note)}</p></div>` : ""}
    <details style="margin-top:1rem"><summary>Show the transcript with highlighted evidence</summary><div class="transcript">${transcriptHtml(t.turns, items)}</div></details>
    <p style="margin-top:0.8rem"><a href="report.html?call=${encodeURIComponent(t.call_code)}">Open the full report</a> · <a href="index.html">See the dashboard</a></p>`;
  resultEl.scrollIntoView({ behavior: "smooth", block: "start" });
}

(async function init() {
  lookups = await loadLookups();
  repSelect.innerHTML = lookups.reps.map((r) => `<option value="${escapeHtml(r.rep_code)}">${escapeHtml(r.display_name)} · ${escapeHtml(r.territory || "")}</option>`).join("");
  checklist.innerHTML = lookups.questions.map((q) => `<li><span class="q-code">${escapeHtml(q.question_code)}</span><span>${escapeHtml(q.question_text)}${q.is_disclosure ? ' <span class="src-tag">Disclosure</span>' : ""}</span></li>`).join("");
  setActive(false);
  startBtn.disabled = false;
})();
