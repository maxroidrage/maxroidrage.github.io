import { escapeHtml, loadLookups } from "./shared.js";

const qList = document.getElementById("q-list");
const repList = document.getElementById("rep-list");

(async function init() {
  const { reps, questions } = await loadLookups();
  qList.innerHTML = questions.map((q) => `<li class="${q.is_disclosure ? "partial" : ""}">
    <div class="q-head"><strong>${escapeHtml(q.question_code)} · ${escapeHtml(q.question_text)}</strong>${q.is_disclosure ? '<span class="chip-status st-partial">Required disclosure</span>' : ""}</div>
    <p class="q-evidence">${escapeHtml(q.intent)}</p>
  </li>`).join("");
  repList.innerHTML = reps.map((r) => `<article class="scorecard">
    <div>
      <h3>${escapeHtml(r.display_name)}</h3>
      <p class="meta">${escapeHtml(r.territory || "")}</p>
      <p class="meta">${escapeHtml(r.habit_label)}</p>
    </div>
  </article>`).join("");
})();
