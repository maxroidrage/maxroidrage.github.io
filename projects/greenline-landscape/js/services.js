import { createDb, loadJobs, formatStamp } from "./shared.js";

const db = createDb();
const stat = document.getElementById("hero-flagged");
const text = document.getElementById("hero-flagged-text");
const checked = document.getElementById("hero-checked");

async function refresh() {
  try {
    const jobs = await loadJobs(db);
    const flagged = jobs.filter((j) => j.dispatch_status === "flagged").length;
    const approved = jobs.filter((j) => j.dispatch_status === "approved").length;
    if (stat) stat.textContent = String(flagged);
    if (text) {
      text.textContent = flagged === 1
        ? "job this week is flagged by the forecast and waiting for a dispatcher to approve a new date."
        : "jobs this week are flagged by the forecast and waiting for a dispatcher to approve a new date.";
      if (approved) text.textContent += ` ${approved} already moved to a better day today.`;
    }
    const latest = jobs.map((j) => j.forecast_checked_at).filter(Boolean).sort().pop();
    if (checked) checked.textContent = latest ? `Forecast from Open-Meteo, checked ${formatStamp(latest)}.` : "";
  } catch (err) {
    if (text) text.textContent = "The forecast summary could not be loaded right now.";
  }
}

await refresh();
db.channel("greenline-services")
  .on("postgres_changes", { event: "*", schema: "public", table: "greenline_jobs" }, refresh)
  .subscribe();
