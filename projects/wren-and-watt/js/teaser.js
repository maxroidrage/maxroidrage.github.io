import { createDb, excerpt, formatDate } from "./shared.js";

const db = createDb();
const grid = document.getElementById("teaser-grid");
const empty = document.getElementById("teaser-empty");
if (!grid) {
  /* Landing teaser is only on Services. */
} else {
  const { data, error } = await db
    .from("repair_jobs")
    .select("id, employee, appliance_type, model_number, notes, completed_on")
    .eq("status", "completed")
    .order("completed_on", { ascending: false })
    .order("updated_at", { ascending: false })
    .limit(3);

  if (error || !data || !data.length) {
    if (empty) empty.hidden = false;
  } else {
    if (empty) empty.hidden = true;
    grid.innerHTML = data
      .map((job) => {
        const title = job.appliance_type || "Appliance repair";
        const when = formatDate(job.completed_on);
        const who = job.employee ? `Technician: ${job.employee}` : "";
        const meta = [when, job.model_number, who].filter(Boolean).join(" · ");
        const notes = excerpt(job.notes, 120);
        return `<article class="teaser-card">
          <p class="meta">${escapeHtml(meta)}</p>
          <h3>${escapeHtml(title)}</h3>
          ${notes ? `<p>${escapeHtml(notes)}</p>` : ""}
        </article>`;
      })
      .join("");
  }
}

function escapeHtml(value) {
  return String(value || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}
