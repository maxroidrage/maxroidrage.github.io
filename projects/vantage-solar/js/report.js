import { db, escapeHtml, formatStamp, scoreClass, sourceLabel, transcriptHtml, questionResultsHtml, loadLookups } from "./shared.js";

const root = document.getElementById("report-root");
const code = new URLSearchParams(location.search).get("call") || "";

async function load() {
  if (!code) {
    root.innerHTML = `<p>No call selected. <a href="index.html">Back to the dashboard</a></p>`;
    return;
  }
  const lookups = await loadLookups();
  const { data: t, error } = await db
    .from("callqa_transcripts")
    .select("*, callqa_reports(*, callqa_report_items(*))")
    .eq("call_code", code)
    .maybeSingle();
  if (error || !t) {
    root.innerHTML = `<p>That call could not be found. <a href="index.html">Back to the dashboard</a></p>`;
    return;
  }
  const rep = lookups.reps.find((r) => r.id === t.rep_id) || {};
  const report = Array.isArray(t.callqa_reports) ? t.callqa_reports[0] : t.callqa_reports;
  const items = report
    ? [...report.callqa_report_items].sort((a, b) => a.question_code.localeCompare(b.question_code, undefined, { numeric: true }))
    : [];
  document.title = `${t.call_code} · ${rep.display_name || "Rep"} | Vantage Home Solar`;

  const header = `<div class="section-head">
      <p class="eyebrow">Call report · <span class="src-tag src-${escapeHtml(t.source)}">${sourceLabel(t.source)}</span></p>
      <h1>${escapeHtml(t.call_code)} · ${escapeHtml(rep.display_name || "Rep")}</h1>
      <p class="lede">Customer: ${escapeHtml(t.customer_label)}${t.customer_persona ? " · " + escapeHtml(t.customer_persona) : ""} · ${formatStamp(t.called_at)}</p>
    </div>`;

  const scoreBlock = report
    ? `<div class="kpi-row">
        <div class="kpi"><span>Overall score</span><strong><span class="score-pill ${scoreClass(report.overall_score)}">${report.overall_score}%</span></strong><small>asked = 1, partial = ½</small></div>
        <div class="kpi"><span>Asked</span><strong>${report.asked_count}</strong><small>of ${lookups.questions.length} required items</small></div>
        <div class="kpi"><span>Partial</span><strong>${report.partial_count}</strong><small>touched but incomplete</small></div>
        <div class="kpi"><span>Missed</span><strong>${report.missed_count}</strong><small>${(report.missed_questions || []).length ? escapeHtml(report.missed_questions.join(", ")) : "none"}</small></div>
      </div>`
    : `<p class="notice">${t.status === "failed" ? "Grading did not finish for this call." : "This call has not been graded yet."}</p>`;

  const left = `<div class="panel-card">
      <h2>Questionnaire check</h2>
      ${report && report.summary ? `<p class="lede">${escapeHtml(report.summary)}</p>` : ""}
      <ul class="q-results">${questionResultsHtml(items, lookups.questions)}</ul>
      ${report && report.coaching_note ? `<div class="coaching"><h3>Coaching note for ${escapeHtml(rep.display_name || "the rep")}</h3><p>${escapeHtml(report.coaching_note)}</p></div>` : ""}
      ${report ? `<p class="q-evidence">Graded by ${escapeHtml(report.model || "Gemini")} · ${formatStamp(report.created_at)}</p>` : ""}
    </div>`;

  const right = `<div class="panel-card">
      <h2>Transcript</h2>
      <p class="lede">Highlighted words are the evidence the AI reviewer quoted for a question.</p>
      <div class="transcript">${transcriptHtml(t.turns, items, new Map())}</div>
    </div>`;

  let alertHtml = "";
  if (report && t.source !== "seeded") {
    const { data: a } = await db.rpc("get_callqa_alert_status", { p_call_code: t.call_code });
    const st = a && a.ok ? a.alert_status : "not_recorded";
    const text = {
      sent: "Manager alert logged to the Call Reports sheet. The Zap emails the manager (stand-in inbox) when it picks up the new row, usually within a few minutes.",
      queued: "Manager alert queued.",
      waiting_for_apps_script_type: "Manager alert recorded while alerts were switched off.",
      skipped_rate_limit: "Manager alert skipped by the hourly cap (5 per hour).",
      failed: "Manager alert failed.",
      not_recorded: "No manager alert recorded.",
    }[st] || "Manager alert status unknown.";
    alertHtml = `<p class="notice alert-note">${escapeHtml(text)}</p>`;
  }

  root.innerHTML = `${header}${scoreBlock}<div class="report-layout report-layout-spaced">${left}${right}</div>${alertHtml}<p class="back-link"><a href="index.html">← Back to the dashboard</a></p>`;
}

load().catch(() => {
  root.innerHTML = `<p>Could not load this report. Please refresh.</p>`;
});

// Refresh when this call's report arrives (e.g. grading finishes after the page loads).
db.channel("vantage-report")
  .on("postgres_changes", { event: "*", schema: "public", table: "callqa_reports" }, () => load().catch(() => {}))
  .on("postgres_changes", { event: "UPDATE", schema: "public", table: "callqa_transcripts" }, () => load().catch(() => {}))
  .subscribe();
