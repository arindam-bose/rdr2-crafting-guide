// ============================================================
// The More menu on the tab bar: Stats and Settings.
//
// It is a <details>, which opens and shuts by itself; this only
// adds what a menu is expected to do besides -- shut when you tap
// somewhere else, press Esc, or pick one of its pages.  A classic
// script, so the static material and recipe pages can load it too,
// without the app behind them.
// ============================================================

(function () {
  const more = document.querySelector('.tabs .tab-more');
  if (!more) return;

  const shut = () => { more.open = false; };

  // A tap outside only shuts the menu: caught on the way down and
  // stopped there, so it does not also land on what was under it -- a
  // stepper on Inventory, a card on Materials.  A page picked from the
  // menu shuts it and goes on to that page.
  document.addEventListener('click', (event) => {
    if (!more.open) return;
    if (!more.contains(event.target)) {
      event.preventDefault();
      event.stopPropagation();
      shut();
    } else if (event.target.closest('.more-menu a')) {
      shut();
    }
  }, true);

  document.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape' || !more.open) return;
    shut();
    more.querySelector('summary').focus();
  });

  // Back and Forward change the page without a click.
  window.addEventListener('hashchange', shut);
})();
