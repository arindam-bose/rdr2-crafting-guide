// ============================================================
// Boot and routing.
//
// Order matters: open the database, replay the ledger out of
// IndexedDB, and only then render — otherwise the first paint
// shows a personal layer that is briefly empty.
// ============================================================

import * as backup from './backup.js';
import * as importer from './import.js';
import * as db from './db.js';
import * as nav from './nav.js';
import * as notice from './notice.js';
import * as prefs from './prefs.js';
import * as store from './store.js';
import * as theme from './theme.js';
import { errorBox, longStamp, plural, stampDate } from './render.js';
import { toast, offerReload } from './toast.js';
import * as materials from './views/materials.js';
import * as inventory from './views/inventory.js';
import * as recipes from './views/recipes.js';
import * as settings from './views/settings.js';
import * as stats from './views/stats.js';

// Each route names itself: the tab label, and the heading under it.
const ROUTES = {
  materials: { title: 'Materials',
               view: () => materials },
  recipes:   { title: 'Recipes',
               view: () => recipes },
  inventory: { title: 'Inventory',
               view: () => inventory },
  stats:     { title: 'Stats',
               view: () => stats },
  settings:  { title: 'Settings',
               view: () => settings },
};

const DEFAULT_ROUTE = 'materials';

const view = document.getElementById('view');
const pageTitle = document.getElementById('page-title');
const tabs = document.querySelector('.tabs');
const modeToggle = document.getElementById('mode-toggle');
const backupBtn = document.getElementById('backup-btn');
const importBtn = document.getElementById('import-btn');
const statusStrip = document.getElementById('status-strip');
const firstNote = document.getElementById('first-note');

// ------------------------------------------------------------
// the pinned page head
//
// On a desktop, a page's search, filters and tabs (its .view-head)
// stay pinned under the masthead as the list scrolls -- see app.css.
// The masthead's height is not fixed (its type loads late, and it
// wraps), so it is measured, and the head pins just under it; the
// head's own height is measured too, so that tabbing to a card
// scrolls it clear of the head rather than under it.  watchHead()
// follows the head from page to page.  Once
// it is pinned it takes a shadow, so the list visibly runs under it;
// before then, sitting in the page, it should look like the page.
// ------------------------------------------------------------

const chrome = document.querySelector('.chrome');
let watchedHead = null;
const sizes = new ResizeObserver(() => {
  const root = document.documentElement.style;
  root.setProperty('--chrome-h', `${chrome.offsetHeight}px`);
  root.setProperty('--head-h', `${watchedHead?.offsetHeight ?? 0}px`);
});
sizes.observe(chrome);

// Run on every page change as well as on scroll: the page is not
// scrolled back to the top between pages, so a head can arrive already
// stuck, and with no scroll to tell it so.
function watchHead() {
  if (watchedHead) sizes.unobserve(watchedHead);
  watchedHead = view.querySelector('.view-head');
  if (watchedHead) sizes.observe(watchedHead);
  markPinned();
}

function markPinned() {
  const head = watchedHead;
  if (!head) return;
  const pinned = window.scrollY > 0
    && head.getBoundingClientRect().top <= chrome.offsetHeight + 0.5
    && getComputedStyle(head).position === 'sticky';
  head.classList.toggle('pinned', pinned);
}

let pinning = false;
window.addEventListener('scroll', () => {
  if (pinning || !watchedHead) return;
  pinning = true;
  requestAnimationFrame(() => {
    pinning = false;
    markPinned();
  });
}, { passive: true });

const FIRST_NOTE_SEEN = 'rdr2:first-note-seen';

// Held here as well as stored, so "Got it" still works for the rest of
// the visit in a browser that will not keep the preference.
let firstNoteDismissed = false;

// Left behind by the old "Not now" on Inventory's Personalize offer,
// which General's read-only notice replaced; nothing reads it now.
prefs.remove('rdr2:personalize-offer-dismissed');

let current = null;     // the mounted view's { update, destroy }
let currentName = null;

/**
 * The masthead switch, told which way it is set -- and the one-time
 * note about where the data lives, which only Personalize has a reason
 * to say.  Both are preferences, so both can paint before the database.
 */
function paintMode() {
  const personal = store.isPersonal();
  modeToggle.setAttribute('aria-checked', String(personal));
  // Which mode is on, then what a tap does -- a tooltip that only
  // described the two never said which one you were in.
  modeToggle.title = personal
    ? 'Personalize: tracking what you have. Tap for General, the plain reference.'
    : 'General: the plain reference. Tap for Personalize, which tracks what you have.';
  firstNote.hidden = !personal || firstNoteDismissed
                   || prefs.get(FIRST_NOTE_SEEN) !== null;
}

/**
 * The masthead's Back up button: there in Personalize once something
 * has been logged, wearing a dot once a backup is due and a red one
 * once it is overdue.  Its label says how much is unsaved.
 */
function paintBackup() {
  // Import beside it: in Personalize even with nothing logged, which is
  // when a new device most wants it.
  importBtn.hidden = !store.isPersonal();
  backupBtn.hidden = !store.isPersonal() || store.isEmpty();
  if (backupBtn.hidden) return;

  const { count, level } = backup.status();
  if (level === 'ok') delete backupBtn.dataset.due;
  else backupBtn.dataset.due = level;

  const label = count
    ? `Back up: ${plural(count, 'change')} not in a backup yet`
    : 'Back up: everything is in your last backup';
  backupBtn.title = label;
  backupBtn.setAttribute('aria-label', label);
}

/**
 * The strip under the masthead: when what is logged here last changed
 * -- the newest ledger row or recipe mark, the same stamp Bring it
 * back's dialog sets beside a file's -- in Personalize, once there is
 * something.  "Last updated Friday, 13 Nov 2026, 07:54 pm", as the Money and
 * Habit Trackers say it.
 */
function paintStatus() {
  const at = store.isPersonal() && !store.isEmpty() ? stampDate(store.latestChange()) : null;
  statusStrip.hidden = at === null;
  if (at === null) return;
  statusStrip.firstElementChild.textContent = `Last updated ${longStamp(at)}`;
}

// ------------------------------------------------------------
// routing
// ------------------------------------------------------------

/** The page and the card the address asks for. */
function route() {
  const { name, id } = nav.parse();
  return { name: name in ROUTES ? name : DEFAULT_ROUTE, id };
}

// A page you arrive at puts you in its search box, so you can type
// straight away -- but only with a mouse or trackpad.  On a phone
// focusing a field brings the keyboard up over half the list, on
// every change of tab.
const typesFirst = window.matchMedia('(hover: hover) and (pointer: fine)');

/**
 * Arrive at an address.  The page is mounted only when it changes --
 * a cross-link from Materials to Recipes mounts Recipes, but opening
 * a second recipe from the one already showing does not -- and then
 * the view is told which of its cards the address wants open.
 */
function show({ name, id }) {
  const arrived = name !== currentName;
  if (arrived) {
    current?.destroy?.();
    currentName = name;

    for (const tab of tabs.querySelectorAll('a')) {
      if (tab.dataset.route === name) tab.setAttribute('aria-current', 'page');
      else tab.removeAttribute('aria-current');
    }
    // More is lit while one of the pages in its menu is showing, as a
    // tab is for its own page -- the menu itself is shut by
    // js/more-menu.js on the way here.
    const more = tabs.querySelector('.tab-more');
    more?.classList.toggle('here', Boolean(more.querySelector(`a[data-route="${name}"]`)));

    pageTitle.textContent = ROUTES[name].title;
    document.title = `${ROUTES[name].title} · RDR2 Crafting Guide`;

    try {
      current = ROUTES[name].view().mount(view);
    } catch (err) {
      console.error(err);
      view.innerHTML = errorBox(err);
      current = null;
    }
    watchHead();
  }

  current?.focus?.(id);

  // Not when the address opens a card: the dialog has the focus then.
  // Stats and Settings have no search box, so nothing is found there.
  if (arrived && !id && typesFirst.matches) {
    view.querySelector('.toolbar input[type="search"]')?.focus({ preventScroll: true });
  }
}

// ------------------------------------------------------------
// boot
// ------------------------------------------------------------

async function start() {
  // The attribute is already set inline; this is only the browser
  // chrome catching up, now that the stylesheet has been applied.
  theme.syncBrowserChrome();

  // Before the database, not after: the mode is a preference, not a
  // row, and waiting on a wasm download to paint it would show the
  // wrong half of the switch for as long as that took.
  paintMode();
  modeToggle.addEventListener('click', () => {
    store.setPersonal(!store.isPersonal());
    paintMode();                      // the subscription is not up yet
  });
  document.getElementById('first-note-ok').addEventListener('click', () => {
    firstNoteDismissed = true;
    prefs.set(FIRST_NOTE_SEEN, new Date().toISOString());
    paintMode();
  });
  backupBtn.addEventListener('click', backup.backUp);
  document.getElementById('import-file').addEventListener('change', importer.onFileInput);
  importer.listen();

  await db.open();
  await store.hydrate();
  paintMode();                        // hydrate() may have settled it

  // Any write — or a mode flip — refreshes whatever is on screen, and
  // repaints the switch, so Settings' own mode button and this one can
  // never disagree.  The first write is also when the data becomes
  // worth asking the browser to keep.
  store.subscribe(() => {
    paintMode();
    paintBackup();
    paintStatus();
    current?.update?.();
    if (!store.isEmpty()) backup.keep();
  });
  backup.subscribe(paintBackup);

  // A cross-link is a real anchor -- middle-clickable, copyable, and
  // something the keyboard can reach -- but a plain left-click is sent
  // through nav.open() rather than left to the browser, so that every
  // card the app opens leaves the same stamped history entry and can
  // be closed by spending it again.  A modified click is left alone:
  // that is someone opening a tab, not following a link here.
  document.addEventListener('click', (event) => {
    if (event.defaultPrevented || event.button !== 0
        || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;

    const link = event.target.closest('a.xlink[href^="#/"]');
    if (!link) return;

    const { name, id } = nav.parse(link.getAttribute('href'));
    if (!(name in ROUTES) || !id) return;   // let the browser have it

    event.preventDefault();
    nav.open(name, id);
  });

  // The name is a real link home, ./, for a middle-click or a copied
  // address.  A plain click stays in the app rather than reloading the
  // database: from anywhere else it goes to the home page under a
  // clean address, and on the home page already -- where the address
  // would not change and so nothing would happen -- it goes back to
  // the top.
  document.querySelector('.topbar .brand').addEventListener('click', (event) => {
    if (event.button !== 0
        || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();

    const { name, id } = route();
    const home = location.pathname + location.search;
    if (name !== DEFAULT_ROUTE || id) {
      history.pushState(null, '', home);
      self.historyNav?.arrived();         // no event says so
      show(route());
    } else if (location.hash) {
      history.replaceState({ at: history.state?.at }, '', home);
    }

    window.scrollTo({ top: 0, behavior: 'smooth' });
  });

  window.addEventListener('hashchange', () => show(route()));
  show(route());

  // After the page, so it sits over it -- and over its error, if the
  // page could not load, which is who it is for.
  notice.maybeShow();

  paintBackup();
  paintStatus();
  if (!store.isEmpty()) backup.keep();
  // A moment after the page settles, so it is read rather than missed.
  setTimeout(backup.remind, 1500);

  if ('serviceWorker' in navigator) {
    // A first install caches the release this page is running; an
    // update caches a newer one, which this page shows only once it is
    // reloaded -- so it offers the reload.
    navigator.serviceWorker.addEventListener('message', (event) => {
      if (event.data?.type !== 'offline-ready') return;
      const { version } = event.data;
      if (version && version !== self.APP_VERSION?.number) offerReload(version);
      else toast('Cached - this works without a signal now.');
    });
    // `updateViaCache: 'none'` so a check for updates looks past the
    // HTTP cache at js/version.js too, not just at sw.js itself.
    navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).catch((err) => {
      console.warn('offline caching unavailable:', err);
    });
  }
}

// The error box's Reload (render.js): a listener rather than an
// onclick, which the page's policy would refuse.  Set before start(),
// since its failure is the one most likely to need it.
document.addEventListener('click', (event) => {
  if (event.target.closest('.error [data-reload]')) location.reload();
});

start().catch((err) => {
  console.error(err);
  view.innerHTML = errorBox(err);
});
