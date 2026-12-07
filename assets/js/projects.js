(function () {
  var buttons = Array.prototype.slice.call(document.querySelectorAll('.proj-filters [data-filter]'));
  var cards = Array.prototype.slice.call(document.querySelectorAll('#proj-grid [data-category]'));
  var empty = document.getElementById('proj-empty');
  if (!buttons.length) return;

  function apply(filter) {
    var visible = 0;
    cards.forEach(function (card) {
      var cats = (card.getAttribute('data-category') || '').split(/[\s,]+/).filter(Boolean);
      var show = filter === 'all' || cats.indexOf(filter) !== -1;
      card.hidden = !show;
      if (show) visible += 1;
    });
    if (empty) empty.hidden = visible > 0;
    buttons.forEach(function (btn) {
      var on = btn.getAttribute('data-filter') === filter;
      btn.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
  }

  buttons.forEach(function (btn) {
    btn.addEventListener('click', function () {
      apply(btn.getAttribute('data-filter'));
    });
  });
})();
