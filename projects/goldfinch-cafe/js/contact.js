const form = document.getElementById("contact-form");
const message = document.getElementById("form-message");
const optIn = document.getElementById("opt_in");
const optNote = document.getElementById("opt-note");

form?.addEventListener("submit", (event) => {
  event.preventDefault();
  const name = String(form.guest_name.value || "").trim();
  const note = String(form.note.value || "").trim();
  if (!name || !note) {
    message.className = "form-message is-error";
    message.textContent = "Add a name and a short note so we can show how the form behaves.";
    return;
  }
  form.hidden = true;
  message.className = "form-message is-ok";
  message.textContent = optIn && optIn.checked
    ? "Thanks. In a live kitchen, a manager would follow up. This demo did not collect an email — only a local opt-in flag was noted, and nothing was stored on a server."
    : "Thanks. This is a portfolio demo, so the message stayed in the browser and was not stored or emailed.";
  if (optNote) {
    optNote.hidden = false;
    optNote.textContent = optIn && optIn.checked
      ? "Demo opt-in: flagged in this browser only. No mailing list and no email address were saved."
      : "No opt-in was recorded.";
  }
  try {
    if (optIn && optIn.checked) sessionStorage.setItem("gf-demo-opt-in", "1");
    else sessionStorage.removeItem("gf-demo-opt-in");
  } catch (err) {
    /* sessionStorage may be unavailable */
  }
});
