(function () {
  var header = document.querySelector(".site-header");
  var button = document.querySelector(".menu-button");
  var menu = document.getElementById("site-menu");
  var inner = header && header.querySelector(".header-inner");
  if (!header || !button || !menu || !inner) return;

  var supportsPopover = typeof HTMLElement !== "undefined" && "popover" in HTMLElement.prototype;

  function setExpanded(open) {
    button.setAttribute("aria-expanded", open ? "true" : "false");
  }

  function isMenuOpen() {
    if (supportsPopover && typeof menu.matches === "function" && menu.matches(":popover-open")) return true;
    return menu.classList.contains("is-open");
  }

  function closeMenu() {
    if (supportsPopover && typeof menu.hidePopover === "function") {
      try { menu.hidePopover(); } catch (err) { /* already closed or not a popover */ }
    }
    menu.classList.remove("is-open");
    setExpanded(false);
  }

  function openMenu() {
    if (supportsPopover && typeof menu.showPopover === "function" && menu.hasAttribute("popover")) {
      try { menu.showPopover(); } catch (err) { menu.classList.add("is-open"); }
    } else {
      menu.classList.add("is-open");
    }
    setExpanded(true);
  }

  if (supportsPopover) {
    menu.addEventListener("toggle", function (event) {
      setExpanded(event.newState === "open");
    });
  } else {
    button.removeAttribute("popovertarget");
    menu.removeAttribute("popover");
    button.addEventListener("click", function () {
      if (header.classList.contains("is-wide")) return;
      if (isMenuOpen()) closeMenu();
      else openMenu();
    });
    document.addEventListener("click", function (event) {
      if (header.classList.contains("is-wide") || !isMenuOpen()) return;
      if (menu.contains(event.target) || button.contains(event.target)) return;
      closeMenu();
    });
  }

  document.addEventListener("keydown", function (event) {
    if (event.key === "Escape" && isMenuOpen()) {
      closeMenu();
      button.focus();
    }
  });

  var frame = 0;
  function measure() {
    header.classList.add("is-measuring");
    closeMenu();
    header.classList.add("is-wide");
    if (supportsPopover) menu.removeAttribute("popover");
    var overflows = inner.scrollWidth > inner.clientWidth + 1;
    if (overflows) {
      header.classList.remove("is-wide");
      if (supportsPopover) menu.setAttribute("popover", "auto");
    } else {
      header.classList.add("is-wide");
      setExpanded(false);
    }
    header.classList.remove("is-measuring");
  }

  function schedule() {
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(measure);
  }

  window.addEventListener("resize", schedule);
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(schedule);
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", schedule);
  } else {
    schedule();
  }
})();
