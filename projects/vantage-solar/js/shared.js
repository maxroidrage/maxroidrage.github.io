import { createClient } from "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.120.0/+esm";
import { SUPABASE_URL, SUPABASE_KEY, CALLQA_FUNCTION_URL } from "./config.js";

export const db = createClient(SUPABASE_URL, SUPABASE_KEY, {
  auth: { persistSession: false, autoRefreshToken: false },
  realtime: { params: { eventsPerSecond: 5 } },
});

export function escapeHtml(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

export function formatStamp(iso) {
  if (!iso) return "";
  return new Date(iso).toLocaleString("en-US", {
    timeZone: "America/Chicago",
    weekday: "short",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  }) + " CT";
}

export function scoreClass(score) {
  if (score === null || score === undefined) return "";
  if (score >= 90) return "good";
  if (score >= 75) return "mid";
  return "low";
}

export function sourceLabel(source) {
  if (source === "simulated") return "Simulated";
  if (source === "roleplay") return "Role-play";
  return "Seeded history";
}

// Anonymous per-browser session id, used only for demo rate limits.
export function getSessionId() {
  const key = "vantage_session_id";
  try {
    let id = localStorage.getItem(key);
    if (!id) {
      id = (crypto.randomUUID ? crypto.randomUUID() : String(Date.now()) + Math.random().toString(16).slice(2)).replace(/[^a-zA-Z0-9_-]/g, "");
      localStorage.setItem(key, id);
    }
    return id;
  } catch {
    return "nostore-" + Math.random().toString(36).slice(2, 14);
  }
}

export async function callFunction(action, payload = {}) {
  const res = await fetch(CALLQA_FUNCTION_URL, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      apikey: SUPABASE_KEY,
      Authorization: "Bearer " + SUPABASE_KEY,
    },
    body: JSON.stringify({ action, session_id: getSessionId(), ...payload }),
  });
  let data = {};
  try { data = await res.json(); } catch { data = {}; }
  if (!res.ok || data.ok === false) {
    const err = new Error(friendlyError(data.error, res.status));
    err.code = data.error || String(res.status);
    throw err;
  }
  return data;
}

export function friendlyError(code, status) {
  if (code === "demo_limit" || status === 429) return "Demo limit reached for now. Please try again in a little while.";
  if (code === "llm_key_missing") return "The AI step is waiting for its server-side key.";
  if (code === "too_short") return "Send at least two rep messages before ending the call.";
  if (code === "roleplay_not_found") return "That role-play session could not be found. Start a new call.";
  if (code === "roleplay_too_long") return "This practice call is long enough. End the call to get your report.";
  if (String(code || "").startsWith("llm_")) return "The AI service is busy right now. Please try again in a minute.";
  return "Something went wrong. Please try again.";
}

export function transcriptHtml(turns, items = [], questions = new Map()) {
  const marks = new Map();
  for (const it of items) {
    if (!it.evidence_quote || !it.evidence_turn) continue;
    if (!marks.has(it.evidence_turn)) marks.set(it.evidence_turn, []);
    marks.get(it.evidence_turn).push(it);
  }
  return (turns || []).map((t, i) => {
    const n = i + 1;
    let text = escapeHtml(t.text);
    const found = marks.get(n) || [];
    for (const it of found) {
      const q = escapeHtml(it.evidence_quote);
      const idx = text.toLowerCase().indexOf(q.toLowerCase());
      if (idx >= 0) {
        const cls = it.status === "partial" ? "partial" : "asked";
        text = text.slice(0, idx) + `<mark class="${cls}" data-q="${escapeHtml(it.question_code)}">` + text.slice(idx, idx + q.length) + `</mark>` + text.slice(idx + q.length);
      }
    }
    const tags = found.map((it) => `<span class="chip-status st-${it.status}">${escapeHtml(it.question_code)}</span>`).join(" ");
    const who = t.speaker === "Customer" ? "Customer" : "Rep";
    return `<div class="turn ${who === "Customer" ? "customer" : "rep"}" id="turn-${n}"><span class="who">${who} · ${n}</span><p>${text}${tags ? " " + tags : ""}</p></div>`;
  }).join("");
}

export function questionResultsHtml(items, questions) {
  const byCode = new Map(questions.map((q) => [q.question_code, q]));
  return items.map((it) => {
    const q = byCode.get(it.question_code) || {};
    const label = it.status === "asked" ? "Asked" : it.status === "partial" ? "Partial" : "Missed";
    const evidence = it.evidence_quote
      ? `<p class="q-evidence">Evidence${it.evidence_turn ? ` (turn ${it.evidence_turn})` : ""}: <q>${escapeHtml(it.evidence_quote)}</q></p>`
      : "";
    const note = it.note ? `<p class="q-evidence">${escapeHtml(it.note)}</p>` : "";
    return `<li class="${it.status}"><div class="q-head"><strong>${escapeHtml(it.question_code)} · ${escapeHtml(q.question_text || "")}</strong><span class="chip-status st-${it.status}">${label}</span></div>${evidence}${note}</li>`;
  }).join("");
}

export async function loadLookups() {
  const [{ data: reps }, { data: questions }] = await Promise.all([
    db.from("callqa_reps").select("*").order("sort_order"),
    db.from("callqa_questions").select("*").order("sort_order"),
  ]);
  return { reps: reps || [], questions: questions || [] };
}

export async function loadCalls(limit = 200) {
  const { data, error } = await db
    .from("callqa_transcripts")
    .select("id, call_code, rep_id, customer_label, customer_persona, called_at, source, status, callqa_reports(id, overall_score, asked_count, partial_count, missed_count, missed_questions, created_at)")
    .order("called_at", { ascending: false })
    .limit(limit);
  if (error) throw error;
  return (data || []).map((t) => {
    const r = Array.isArray(t.callqa_reports) ? t.callqa_reports[0] : t.callqa_reports;
    return { ...t, report: r || null };
  });
}
