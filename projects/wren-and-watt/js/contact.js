(function () {
  var form = document.getElementById("contact-form");
  var confirm = document.getElementById("contact-confirm");
  if (!form || !confirm) return;

  form.addEventListener("submit", function (event) {
    event.preventDefault();
    if (!form.reportValidity()) return;
    form.hidden = true;
    form.reset();
    confirm.hidden = false;
    if (typeof confirm.focus === "function") confirm.focus();
  });
})();
