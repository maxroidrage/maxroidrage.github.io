import { db, escapeHtml, formatStamp, scoreClass, sourceLabel, callFunction, loadLookups, loadCalls } from "./shared.js";

const scorecardsEl = document.getElementById("scorecards");
const qRatesEl = document.getElementById("q-rates");
const recentBody = document.getElementById("recent-body");
const simulateBtn = document.getElementById("simulate-btn");
const simulateStatus = document.getElementById("simulate-status");
const kpi = {
  calls: document.getElementById("kpi-calls"),
  avg: document.getElementById("kpi-avg"),
  missed: document.getElementById("kpi-missed"),
  new: document.getElementById("kpi-new"),
};

let lookups = { reps: [], questions: [] };
let calls = [];
const knownIds = new Set();

function reportOf(c) { return c.report; }

function renderKpis() {
  const graded = calls.filter((c) => c.report);
  kpi.calls.textContent = String(calls.length);
  const avg = graded.length ? Math.round(graded.reduce((s, c) => s + c.report.overall_score, 0) / graded.length) : null;
  kpi.avg.textContent = avg === null ? "—" : avg + "%";
  const live = calls.filter((c) => c.source !== "seeded").length;
  kpi.new.textContent = String(live);
  const counts = new Map();
  for (const c of graded) for (const q of c.report.missed_questions || []) counts.set(q, (counts.get(q) || 0) + 1);
  let top = null;
  for (const [q, n] of counts) if (!top || n > top[1]) top = [q, n];
  if (top) {
    const q = lookups.questions.find((x) => x.question_code === top[0]);
    kpi.missed.textContent = top[0];
    document.getElementById("kpi-missed-label").textContent = q ? q.question_text : "Most-missed question";
  } else {
    kpi.missed.textContent = "—";
  }
}

function renderScorecards() {
  scorecardsEl.innerHTML = lookups.reps.map((rep) => {
    const mine = calls.filter((c) => c.rep_id === rep.id).sort((a, b) => new Date(a.called_at) - new Date(b.called_at));
    const graded = mine.filter((c) => c.report);
    const avg = graded.length ? Math.round(graded.reduce((s, c) => s + c.report.overall_score, 0) / graded.length) : null;
    const counts = new Map();
    for (const c of graded) for (const q of c.report.missed_questions || []) counts.set(q, (counts.get(q) || 0) + 1);
    const common = [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 2).map(([q]) => q);
    const trend = graded.slice(-8).map((c) => {
      const s = c.report.overall_score;
      return `<i class="${scoreClass(s)}" style="height:${Math.max(8, s)}%" title="${escapeHtml(c.call_code)}: ${s}%"></i>`;
    }).join("");
    return `<article class="scorecard">
      <div>
        <h3>${escapeHtml(rep.display_name)}</h3>
        <p class="meta">${escapeHtml(rep.territory || "")} · ${graded.length} graded call${graded.length === 1 ? "" : "s"}</p>
        <p class="meta">Most missed: ${common.length ? common.map(escapeHtml).join(", ") : "none"}</p>
      </div>
      <span class="score-pill ${scoreClass(avg)}">${avg === null ? "—" : avg + "%"}</span>
      <div class="bar" aria-hidden="true"><i style="width:${avg || 0}%"></i></div>
      <div class="trend" aria-hidden="true">${trend}</div>
    </article>`;
  }).join("");
}

function renderQuestionRates() {
  const graded = calls.filter((c) => c.report);
  const total = graded.length || 1;
  const missed = new Map();
  const partial = new Map();
  for (const c of graded) {
    for (const q of c.report.missed_questions || []) missed.set(q, (missed.get(q) || 0) + 1);
  }
  // partial counts require items; approximate with missed only if unavailable
  void partial;
  const rows = lookups.questions.map((q) => {
    const m = missed.get(q.question_code) || 0;
    const pct = Math.round((m / total) * 100);
    return { q, m, pct };
  });
  qRatesEl.innerHTML = rows.map(({ q, m, pct }) => `<li>
    <span class="q-code">${escapeHtml(q.question_code)}</span>
    <span><span class="q-text">${escapeHtml(q.question_text)}${q.is_disclosure ? ' <span class="src-tag">Disclosure</span>' : ""}</span><span class="q-bar"><i style="width:${pct}%"></i></span></span>
    <span class="q-pct" title="${m} of ${graded.length} graded calls">${pct}%</span>
  </li>`).join("");
}

function renderRecent() {
  const repById = new Map(lookups.reps.map((r) => [r.id, r]));
  recentBody.innerHTML = calls.slice(0, 15).map((c) => {
    const rep = repById.get(c.rep_id);
    const r = reportOf(c);
    const score = r ? `<span class="score-pill ${scoreClass(r.overall_score)}" style="font-size:1rem">${r.overall_score}%</span>`
      : `<span class="status-tag">${c.status === "failed" ? "Grading failed" : c.status === "grading" ? "Grading…" : "Not graded"}</span>`;
    const missed = r && r.missed_questions && r.missed_questions.length
      ? r.missed_questions.map((q) => `<span class="chip-status st-missed">${escapeHtml(q)}</span>`).join(" ")
      : (r ? '<span class="chip-status st-asked">None</span>' : "—");
    const isNew = c.source !== "seeded" && !knownIds.has(c.id + "-seen");
    return `<tr${isNew && calls.indexOf(c) === 0 ? ' class="row-new"' : ""}>
      <td><a href="report.html?call=${encodeURIComponent(c.call_code)}">${escapeHtml(c.call_code)}</a><br /><span class="src-tag src-${escapeHtml(c.source)}">${sourceLabel(c.source)}</span></td>
      <td>${escapeHtml(rep ? rep.display_name : "—")}</td>
      <td>${escapeHtml(c.customer_label)}</td>
      <td>${formatStamp(c.called_at)}</td>
      <td>${score}</td>
      <td>${missed}</td>
    </tr>`;
  }).join("");
}

function renderAll() {
  renderKpis();
  renderScorecards();
  renderQuestionRates();
  renderRecent();
}

async function refresh() {
  calls = await loadCalls();
  renderAll();
}

function setStatus(text, kind) {
  simulateStatus.textContent = text;
  simulateStatus.dataset.kind = kind || "";
}

simulateBtn.addEventListener("click", async () => {
  simulateBtn.disabled = true;
  setStatus("Gemini is writing a new call for a random rep…");
  try {
    const res = await callFunction("simulate");
    const g = res.graded || {};
    if (g.ok) {
      setStatus(`New call ${res.call_code} with ${res.rep} was graded: ${g.score}%.`, "ok");
    } else if (g.error === "demo_limit") {
      setStatus(`New call ${res.call_code} was saved, but grading hit the demo limit. It can be graded later.`, "warn");
    } else {
      setStatus(`New call ${res.call_code} was saved, but grading did not finish. Try again later.`, "warn");
    }
    await refresh();
  } catch (err) {
    setStatus(err.message, "warn");
  } finally {
    simulateBtn.disabled = false;
  }
});

let refreshTimer = null;
function scheduleRefresh() {
  clearTimeout(refreshTimer);
  refreshTimer = setTimeout(() => refresh().catch(() => {}), 600);
}

function subscribe() {
  db.channel("vantage-dashboard")
    .on("postgres_changes", { event: "*", schema: "public", table: "callqa_transcripts" }, scheduleRefresh)
    .on("postgres_changes", { event: "*", schema: "public", table: "callqa_reports" }, scheduleRefresh)
    .subscribe();
}

(async function init() {
  try {
    lookups = await loadLookups();
    await refresh();
    subscribe();
  } catch (err) {
    setStatus("Could not load the dashboard data. Please refresh.", "warn");
  }
})();
