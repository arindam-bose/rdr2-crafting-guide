// ============================================================
// Settings — where your data lives, and how to move it.
//
// The whole personal layer is a browser's worth of rows in
// IndexedDB: private, and gone if you clear site data.  Export
// is therefore not a nicety, it is the backup -- taken here or
// from the masthead's Back up button, both through backup.js.
//
// Import replaces rather than merges.  A ledger id counts up per
// device, so two devices' rows cannot be told apart; merging them
// would double anything imported twice.  One device is the source
// of truth and the other receives.
// ============================================================

import * as store from '../store.js';
import * as theme from '../theme.js';
import { esc, plural, facts, longStamp } from '../render.js';
import * as backup from '../backup.js';
import * as importer from '../import.js';
import * as install from '../install.js';
import { toast, offerReload } from '../toast.js';
import { ledgerDialog } from './ledger.js';
import { statsDialog } from './stats.js';
import { aboutDialog, howToDialog } from './guide.js';

// What Share the guide hands on: the canonical address, and a line to
// go with it for the share sheets that show one.
const SHARE = {
  title: 'Red Dead Redemption II Crafting Guide',
  text: 'Every RDR2 crafting recipe and material, and what you still need for each.',
  url: 'https://arindambose.com/rdr2-crafting-guide/',
};

// The sources the reference data was built from, credited in the order
// they were leaned on, with the Reddit posts kept together at the end.
// `source` is the site or the author; `title` is what the page calls
// itself.
const REFERENCES = [
  { source: 'Red Dead Wiki contributors (Fandom)',
    title: 'Red Dead Redemption 2 | Red Dead Wiki | Fandom',
    url: 'https://reddead.fandom.com/wiki/Red_Dead_Redemption_2' },
  { source: 'IGN',
    title: 'Red Dead Redemption 2 Guide',
    url: 'https://www.ign.com/wikis/red-dead-redemption-2' },
  { source: 'RDR2 Map',
    title: 'Interactive Map of Red Dead Redemption 2 Locations',
    url: 'https://rdr2map.com/' },
  { source: 'RankedBoost',
    title: 'Red Dead Redemption 2 Wiki Guides and Walkthroughs | Database',
    url: 'https://rankedboost.com/red-dead-redemption-2/wiki-guides/' },
  { source: 'RDR2.org',
    title: 'Red Dead Redemption 2 Wiki',
    url: 'https://www.rdr2.org/wiki/' },
  { source: 'Notion Template',
    title: 'Red Dead Redemption II Crafting Personalized',
    url: 'https://www.notion.com/templates/red-dead-redemption-ii-crafting-personalized' },
  { source: 'u/JimmyJames86',
    title: 'RDR2 Hunting and Crafting Guide (story mode)',
    url: 'https://www.reddit.com/r/reddeadredemption/comments/kunnbu/rdr2_hunting_and_crafting_guide_story_mode/' },
  { source: 'u/BazaarOnion',
    title: 'All Required Resource Checklist for Story mode Crafting (Camp Upgrades, Fence Crafting, Trapper Crafting)',
    url: 'https://www.reddit.com/r/RDR2/comments/9u9zjq/all_required_resource_checklist_for_story_mode/' },
  { source: 'u/kingkashue',
    title: 'RDR2 Crafting Spreadsheet - Updates your total based on items wanted (.ods, .xlsx, .pdf)',
    url: 'https://www.reddit.com/r/reddeadredemption/comments/s8wlx3/rdr2_crafting_spreadsheet_updates_your_total/' },
];

// The three faces the page sets type in, each named in its own face
// (`face` picks the class), with where it came from and the licence
// it is used under.  Hand-built HTML rather than another `url`/`title`
// pair like REFERENCES above: a licence line reads as a phrase with a
// couple of links in it, not a single link with a caption.
const FONT_CREDITS = [
  { name: 'Marston', face: 'display',
    html: 'By Neale Davidson, from <a href="https://www.pixelsagas.com" target="_blank" rel="noopener noreferrer">Pixel Sagas</a>, under the Pixel Sagas Freeware Fonts EULA' },
  { name: 'RDR Lino Regular', face: 'heading',
    html: 'From <a href="http://www.onlinewebfonts.com" target="_blank" rel="noopener noreferrer">Web Fonts</a>, under CC BY 4.0' },
  { name: 'FB Remington', face: 'body',
    html: 'From <a href="https://www.dafont.com/fb_remington.font" target="_blank" rel="noopener noreferrer">DaFont</a>, free for professional use' },
];

/**
 * A release date as "5 Oct 2026".  The version file writes a bare day,
 * which a browser reads as midnight UTC, so it is shown in UTC too --
 * in local time it would land on the day before, west of Greenwich.
 */
function released(day) {
  const at = new Date(`${day}T00:00:00Z`);
  if (Number.isNaN(at.getTime())) return day ?? 'unknown';
  return at.toLocaleDateString(undefined,
    { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
}

// sw.js names its cache after the release it holds.
const CACHE_PREFIX = 'rdr2-crafting-v';

// Erase my data, as the page first draws it and as it comes back once
// a confirm is answered or cancelled: one copy, so the two cannot drift.
const RESET_BUTTON = `<button type="button" class="ghost-btn icon-btn erase-btn" id="s-reset"><span
  class="icon icon-erase" aria-hidden="true"></span>Erase my data</button>`;

/** The release the offline copy holds, from its cache's name, or null. */
/**
 * Whether release `a` comes after `b`, figure by figure ("1.0.10" after
 * "1.0.9"): a cached copy is only an update when it is newer than the
 * page running, never just different from it.
 */
function newer(a, b) {
  const pa = a.split('.').map(Number);
  const pb = b.split('.').map(Number);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (d) return d > 0;
  }
  return false;
}

async function cachedRelease() {
  if (!('caches' in self)) return null;
  const name = (await caches.keys()).find((n) => n.startsWith(CACHE_PREFIX));
  return name ? name.slice(CACHE_PREFIX.length) : null;
}

export function mount(root) {
  root.innerHTML = `
    <div class="settings">
      <section class="panel">
        <h3>Personalize and General</h3>
        <p class="note">
          <strong>Personalize</strong> folds in what you own: cards show what
          you have against what a vendor wants, recipes can be crafted, and
          anything crafted drops out of the way.</p>
        <p class="note">
          <strong>General</strong> ignores all of it and shows the reference
          data whole - every recipe, every material, every quantity.</p>
        <div class="panel-actions">
          <button type="button" class="ghost-btn" id="s-mode"></button>
        </div>
      </section>

      <section class="panel">
        <h3>Appearance</h3>
        <p class="note">Remembered on this device only, since
          the right one depends on where you are reading it.</p>
        <div class="segmented" role="tablist" id="s-theme">
          ${theme.THEMES.map((t) => `
            <button type="button" role="tab" data-theme="${esc(t.id)}"
                    aria-selected="false">${esc(t.label)}</button>`).join('')}
        </div>
      </section>

      <section class="panel">
        <h3>Take it with you</h3>
        <p class="note">Everything you have logged, as one text file. Keep it
          somewhere safe - clearing this site's data erases the original.</p>
        <p class="note" id="s-last"></p>
        <div class="panel-actions">
          <button type="button" class="more-btn" id="s-send" hidden>Send to an app</button>
          <button type="button" class="more-btn icon-btn" id="s-download"><span
            class="icon icon-download" aria-hidden="true"></span>Download</button>
          <button type="button" class="ghost-btn" id="s-copy">Copy to clipboard</button>
        </div>
      </section>

      <section class="panel">
        <h3>Bring it back</h3>
        <p class="note">Reading a file <strong>replaces</strong> what is on this
          device. Nothing is written until you confirm. In Personalize, Import at
          the top does the same from any page, or drop the file anywhere.</p>
        <div class="panel-actions">
          <label class="more-btn file-btn icon-btn"><span
            class="icon icon-upload" aria-hidden="true"></span>Upload a file
            <input type="file" id="s-file" accept="${importer.ACCEPT}">
          </label>
          <button type="button" class="ghost-btn" id="s-paste-toggle"
                  aria-expanded="false" aria-controls="s-paste-box">Paste instead</button>
        </div>
        <div class="paste" id="s-paste-box" hidden>
          <textarea id="s-paste" rows="4" spellcheck="false"
                    placeholder="Paste the contents of an export…"></textarea>
          <button type="button" class="ghost-btn" id="s-read">Read this</button>
        </div>
      </section>

      <section class="panel">
        <h3>Offline</h3>
        <p class="note" id="s-offline">Checking…</p>
        <p class="note" id="s-kept" hidden></p>
        <div class="panel-actions">
          <button type="button" class="ghost-btn" id="s-update">Check for updates</button>
        </div>
      </section>

      <section class="panel danger">
        <h3>Erase everything</h3>
        <p class="note">Removes every ledger entry and every recipe you have
          marked. The reference data is untouched. This cannot be undone -
          download a copy first.</p>
        <div class="panel-actions" id="s-danger">
          ${RESET_BUTTON}
        </div>
      </section>

      <section class="panel">
        <h3>Stats</h3>
        <p class="note">
          <strong>View your stats</strong> sums up your progress in
          Personalize - recipes crafted, money spent, outfits completed -
          and opens your ledger from there.<span id="s-stats-why"> Switch to
          Personalize to use it.</span></p>
        <div class="panel-actions">
          <button type="button" class="ghost-btn" id="s-stats"
                  aria-describedby="s-stats-why">View your stats</button>
        </div>
      </section>

      <section class="panel">
        <h3>On your home screen</h3>
        <p class="note">Installed, it opens from its own icon in a window of
          its own, with or without a signal, with no address to type.</p>
        <p class="note" id="s-install-how"></p>
        <div class="panel-actions" id="s-install-actions" hidden>
          <button type="button" class="more-btn" id="s-install">Install</button>
        </div>
      </section>

      <section class="panel">
        <h3>About</h3>
        <dl class="facts" id="s-about"></dl>
      </section>

      <!-- A plain link, not the site's own widget or button image: those
           load from its servers, which this page's policy blocks and its
           promise rules out.  Nothing is fetched until it is tapped. -->
      <section class="panel support">
        <h3>Support the guide</h3>
        <p class="note">The guide is free, with no ads and no accounts,
          and what you log never leaves this browser - it will stay that
          way. If it saved you a ride back to Saint Denis, a coffee keeps it
          going - and so does passing it on to a friend who plays RDR2.</p>
        <div class="panel-actions">
          <a class="coffee-btn" href="https://buymeacoffee.com/arindambose"
             target="_blank" rel="noopener noreferrer">
            <span class="icon icon-coffee" aria-hidden="true"></span>
            Buy me a coffee
          </a>
          <small class="coffee-note">Opens buymeacoffee.com in a new tab</small>
        </div>
        <div class="panel-actions">
          <a class="ghost-btn share-btn" id="s-share" href="${SHARE.url}">Share the guide</a>
          <small class="coffee-note" id="s-share-note"></small>
        </div>
      </section>

      <section class="panel panel-wide">
        <h3>Acknowledgements</h3>
        <p class="note">Where the reference data came from. None of this is
          mine; the guide is only the table they add up to.</p>
        <div class="ack-groups">
          <div>
            <p class="list-label">Reference data</p>
            <ul class="refs">
              ${REFERENCES.map((r) => `
                <li><a href="${esc(r.url)}" target="_blank" rel="noopener noreferrer"
                       ><strong>${esc(r.source)}</strong><small>${esc(r.title)}</small></a></li>`).join('')}
            </ul>
          </div>
          <div>
            <p class="list-label">Fonts used</p>
            <ul class="credits">
              ${FONT_CREDITS.map((f) => `
                <li><strong class="face-${esc(f.face)}">${esc(f.name)}</strong>
                    <small>${f.html}</small></li>`).join('')}
            </ul>
          </div>
        </div>
      </section>
    </div>`;

  const $ = (sel) => root.querySelector(sel);
  const ledger = ledgerDialog();
  const about = aboutDialog();
  const howTo = howToDialog();
  const stats = statsDialog(ledger);

  // The About tile: the two pages of words, the release this is, and
  // the cookie choice.  Nothing here moves with the store, so it is not
  // repainted on every update -- only when the cookie answer changes.
  // "Cookie settings" carries data-consent-open, which js/analytics.js
  // answers by bringing its banner back.
  const { number, date } = self.APP_VERSION ?? {};
  const CONSENT = { granted: 'Accepted', denied: 'Declined' };
  function paintAbout() {
    $('#s-about').innerHTML = facts([
      ['About this tool', '', 'about'],
      ['How to use this tool', '', 'howto'],
      ['Tool version', number ? `v${number}, updated ${released(date)}` : 'unknown'],
      ['Source code', 'On GitHub', '', 'https://github.com/arindam-bose/rdr2-crafting-guide'],
      ['Log Issues and request features', 'On GitHub', '', 'https://github.com/arindam-bose/rdr2-crafting-guide/issues'],
      ['Cookie settings', CONSENT[self.rdr2Consent?.get()] ?? 'Not chosen', 'consent-open'],
    ]);
  }
  paintAbout();
  window.addEventListener('rdr2:consent', paintAbout);
  $('#s-about').addEventListener('click', (event) => {
    if (event.target.closest('[data-about]')) about.open();
    else if (event.target.closest('[data-howto]')) howTo.open();
  });

  // ---- the home screen ------------------------------------------------

  // A real Install button where the browser lends its prompt, and that
  // browser's own steps where it does not.  The prompt can arrive after
  // the page is drawn, so the tile repaints when it does.
  function paintInstall() {
    const now = install.state();
    $('#s-install-actions').hidden = now !== 'prompt';
    $('#s-install-how').innerHTML =
        now === 'running'   ? 'You are using the installed guide.'
      : now === 'installed' ? 'Installed. From now on, open it from its icon.'
      : now === 'prompt'    ? 'This browser can install it in one tap.'
      : install.steps();
  }
  $('#s-install').addEventListener('click', async () => {
    const outcome = await install.prompt();
    if (outcome === 'dismissed') toast('Not installed. The steps are here if you change your mind.');
    else if (outcome === 'unavailable') toast('The browser would not install it from here. Try the steps instead.');
  });
  const unsubscribeInstall = install.subscribe(paintInstall);
  paintInstall();

  // ---- the file itself ------------------------------------------------

  // All three mark the backup taken, and the page hears it through the
  // subscription below, the same as from the masthead button.  Sending
  // is the masthead's own path on a phone; Download stays beside it
  // for a copy kept on the device.
  $('#s-send').hidden = !backup.shares();
  $('#s-send').addEventListener('click', backup.backUp);
  $('#s-download').addEventListener('click', backup.download);

  // ---- passing it on --------------------------------------------------

  // A phone gets its own share sheet, the way any app shares a link; a
  // computer gets the link copied, since a desktop share dialog (Edge,
  // Safari) is a detour when all anyone wants there is to paste it.
  // It stays a real link, so a long press or right-click copies it too.
  const sheet = 'share' in navigator && matchMedia('(pointer: coarse)').matches;
  $('#s-share-note').textContent = sheet ? 'Opens your share menu' : 'Copies the link';
  $('#s-share').addEventListener('click', async (event) => {
    event.preventDefault();
    if (sheet) {
      try {
        await navigator.share(SHARE);
        return;
      } catch (err) {
        if (err.name === 'AbortError') return;        // closed the sheet: nothing to say
      }
    }
    try {
      await navigator.clipboard.writeText(SHARE.url);
      toast('Link copied. Paste it to a friend.');
    } catch {
      toast(`This browser would not let the page copy. The link is ${SHARE.url}`);
    }
  });
  $('#s-copy').addEventListener('click', backup.copy);

  // The same way through as the masthead's Import and a dropped file: import.js.
  $('#s-file').addEventListener('change', importer.onFileInput);

  // A button beside Upload a file rather than a disclosure under it, so
  // the tile's controls stay on one line, level with its neighbours'.
  const pasteToggle = $('#s-paste-toggle');
  function showPaste(open) {
    $('#s-paste-box').hidden = !open;
    pasteToggle.setAttribute('aria-expanded', String(open));
    if (open) $('#s-paste').focus();
  }
  pasteToggle.addEventListener('click', () =>
    showPaste(pasteToggle.getAttribute('aria-expanded') !== 'true'));

  $('#s-read').addEventListener('click', async () => {
    const text = $('#s-paste').value.trim();
    if (!text || !(await importer.offer(text, 'Pasted text'))) return;
    $('#s-paste').value = '';
    showPaste(false);
  });

  // ---- appearance -----------------------------------------------------

  const themeBar = $('#s-theme');

  function paintThemeButtons() {
    const on = theme.current();
    for (const button of themeBar.querySelectorAll('button')) {
      button.setAttribute('aria-selected', String(button.dataset.theme === on));
    }
  }

  themeBar.addEventListener('click', (event) => {
    const button = event.target.closest('button[data-theme]');
    if (!button) return;
    theme.set(button.dataset.theme);
    paintThemeButtons();
  });

  paintThemeButtons();

  // ---- mode, offline, erase -------------------------------------------

  // The masthead switch repaints itself off the same store change.
  $('#s-mode').addEventListener('click', () => store.setPersonal(!store.isPersonal()));

  // Your stats count what you own, which General sets aside, so the
  // button is off there until you switch back -- and the note above
  // says so, in words, rather than leaving a faded button
  // to explain itself.  aria-disabled rather than disabled, so the
  // keyboard still reaches it and a screen reader reads why.
  $('#s-stats').addEventListener('click', () => {
    if (store.isPersonal()) stats.open();
  });

  // A check asks the server for sw.js, and through it js/version.js:
  // a new release number is a new worker, which installs straight away
  // and says so when it is done (main.js offers the reload).  Each
  // outcome is said out loud, or the button seems to do nothing --
  // including a newer release that already landed while this page
  // kept running the old one, which is waiting on a reload, not news.
  $('#s-update').addEventListener('click', async () => {
    const button = $('#s-update');
    const registration = await navigator.serviceWorker?.getRegistration();
    if (!registration) return toast('Offline caching is not running.');

    button.disabled = true;
    button.textContent = 'Checking…';
    try {
      await registration.update();
    } catch {
      return toast('Could not reach the site to check. Try again with a signal.');
    } finally {
      button.disabled = false;
      button.textContent = 'Check for updates';
    }

    const incoming = registration.installing ?? registration.waiting;
    if (!incoming) {
      const cached = await cachedRelease();
      // Only a newer copy: an older one left behind (a worker that never
      // took over, a page loaded past it) is not something to go back to.
      if (cached && number && newer(cached, number)) return offerReload(cached);
      return toast(number
        ? `You have the latest version (v${number}).`
        : 'You have the latest version.');
    }
    toast('Found a newer version - downloading it now.');
    incoming.addEventListener('statechange', () => {
      if (incoming.state === 'redundant') {
        toast('The update did not finish downloading. Try again later.');
      }
    });
  });

  // The status line names the cache, so it follows a new one in.
  const onWorker = (event) => {
    if (event.data?.type === 'offline-ready') reportOffline();
  };
  navigator.serviceWorker?.addEventListener('message', onWorker);

  // Erasing asks twice, in place, rather than through a dialog box.
  // Read from the button, not the target: a tap on Erase my data's
  // icon lands on the icon.
  $('#s-danger').addEventListener('click', async (event) => {
    const id = event.target.closest('button')?.id;
    if (id === 's-reset') {
      // Erase takes the recipe marks as well as the ledger, so the
      // question counts both.
      const { entries, made } = store.stats();
      const what = [entries && plural(entries, 'entry', 'entries'),
                    made && plural(made, 'crafted recipe')]
        .filter(Boolean).join(' and ') || 'everything';
      event.currentTarget.innerHTML = `
        <span class="state-label">Erase ${what}?</span>
        <button type="button" class="ghost-btn" id="s-reset-no">Keep it</button>
        <button type="button" class="more-btn danger-btn" id="s-reset-yes">Erase</button>`;
    } else if (id === 's-reset-no') {
      resetDanger();
    } else if (id === 's-reset-yes') {
      try {
        await store.reset();
        toast('Erased.');
      } catch (err) {
        console.error(err);
        toast('Could not erase - nothing was changed. Try again.');
      }
      resetDanger();
    }
  });

  function resetDanger() {
    $('#s-danger').innerHTML = RESET_BUTTON;
  }

  // ---- what the page reports -------------------------------------------

  function update() {
    const last = backup.lastSaved();
    const { count } = backup.status();
    $('#s-last').textContent = (last
      ? `Last backed up ${longStamp(last)}.`
      : 'Never backed up from this device.')
      + (count ? ` ${plural(count, 'change')} since.` : '');

    $('#s-mode').textContent = store.isPersonal()
      ? 'Switch to General' : 'Switch to Personalize';
    $('#s-stats').setAttribute('aria-disabled', String(!store.isPersonal()));
    $('#s-stats-why').hidden = store.isPersonal();

    reportOffline();
    reportKept();
    ledger.refresh();
    stats.refresh();
  }

  async function reportOffline() {
    const target = $('#s-offline');
    if (!('serviceWorker' in navigator)) {
      target.textContent = 'This browser cannot cache the app for offline use.';
      return;
    }
    const cached = await cachedRelease();
    target.textContent = navigator.serviceWorker.controller
      ? `Cached and ready to use without a signal${cached ? ` (v${cached})` : ''}.`
      : 'Not cached yet - reload once while online.';
  }

  async function reportKept() {
    const target = $('#s-kept');
    const kept = await backup.kept();
    target.hidden = kept === null;
    target.textContent = kept
      ? 'This browser has agreed to keep your data until you clear it yourself.'
      : 'This browser may clear your data on its own - if the site goes '
        + 'unvisited for a while, or space runs low - so keep a backup.';
  }

  const unsubscribe = backup.subscribe(update);

  update();
  return {
    update,
    destroy() {
      window.removeEventListener('rdr2:consent', paintAbout);
      navigator.serviceWorker?.removeEventListener('message', onWorker);
      unsubscribe();
      unsubscribeInstall();
      ledger.destroy();
      stats.destroy();
      about.destroy();
      howTo.destroy();
    },
  };
}
