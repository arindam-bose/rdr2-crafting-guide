// ============================================================
// Stats — your scoreboard, as a page of its own under More.
//
// It was a dialog opened from a tile in Settings; now Settings is
// only controls, and the tally has the room a page gives it.
//
// Your stats count what you own, which General sets aside, so in
// General the page says what it would track and offers the switch --
// no account, no sign-in, the same Personalize the masthead turns on.
//
// Read-only, and repainted on every store change, so a craft logged
// in another tab keeps the numbers true.  Its "Ledger entries" count
// opens the ledger over it.
// ============================================================

import * as store from '../store.js';
import { esc, facts, plural, icon, stationIcon, stationColour, money, tallyRow } from '../render.js';
import { ledgerDialog } from './ledger.js';

// recipes.category is mostly stored singular -- "Hat", not "Hats" -- so
// the Recipes page filter reads as one kind of thing; the things worn
// as a pair (Boots, Chaps, Gloves) are the exception.  A tally here is
// a count of several, so this page pluralises on the way out instead;
// irregular ones (a word ending in a consonant then "y") are listed,
// everything else just takes an "s".  A category already plural (Boots,
// or a campfire one such as "Hunting Accessories") is left alone rather
// than doubled up.
const CATEGORY_PLURAL = {
  Accessory: 'Accessories',
};

// By category's vendors, in the order the game's camp leads you to them;
// any other vendor the data grows is listed after them.
const VENDOR_ORDER = ['station-pearson', 'station-trapper', 'station-fence'];

function pluralCategory(category) {
  if (!category) return category;
  const words = category.split(' ');
  const last = words.pop();
  const plural = last.endsWith('s') ? last : CATEGORY_PLURAL[last] ?? `${last}s`;
  return [...words, plural].join(' ');
}

/** What General shows: what the page would track, and the switch. */
function generalNote() {
  return `
    <section class="restore-offer personalize-offer">
      <p class="note"><strong>Stats are for Personalize.</strong> General is
        the plain reference, with nothing of yours in it. Turn on Personalize
        and log what you have, and this page tracks your progress: recipes
        crafted for each vendor and category, money spent crafting, outfits
        completed, and every entry you have logged. No account or sign-in -
        it all stays on this device.</p>
      <div class="panel-actions">
        <button type="button" class="more-btn" id="st-personalize">Turn on Personalize</button>
      </div>
    </section>`;
}

/** The scoreboard itself, in the tiles Settings uses too. */
function scoreboard() {
  const s = store.stats();

  return `
    <div class="settings stats">
      <section class="panel">
        <h3>Overall</h3>
        <dl class="facts">${facts([
          ['Ledger entries', s.entries, 'ledger'],
          ['Materials held', s.materials
            ? `${plural(s.materials, 'kind')} in ${plural(s.places, 'place')}`
            : 'nothing yet'],
          ['Recipes crafted', `${s.made}/${s.vendorRecipes}`],
          ['Spent crafting', money(s.spentCents)],
          ['Outfits completed', `${s.outfitsDone} of ${s.outfits}`],
        ])}</dl>
      </section>

      <section class="panel">
        <h3>By vendor</h3>
        <div class="demands">${
          s.byVendor.map((v) => progressRow(v.station, v.made, v.total,
            { colour: stationColour(v.color), mark: icon(stationIcon(v.station_id)) })).join('')
        }</div>
      </section>

      ${animalsPanel(store.animalsDone())}

      <section class="panel panel-wide">
        <h3>By category</h3>
        ${[...new Set([...VENDOR_ORDER, ...s.byCategory.map((c) => c.station_id)])].map((id) => {
          const rows = s.byCategory.filter((c) => c.station_id === id);
          if (!rows.length) return '';
          return `
            <div class="stat-group">
              <p class="list-label">${icon(stationIcon(id))}${esc(rows[0].station)}</p>
              <div class="stat-grid">${rows.map((c) =>
                progressRow(pluralCategory(c.category), c.made, c.total)).join('')}</div>
            </div>`;
        }).join('')}
      </section>
    </div>`;
}

export function mount(root) {
  const ledger = ledgerDialog();

  // Every repaint replaces the page, so the focus is carried across:
  // to the same control if it is still there, and from Turn on
  // Personalize -- which the repaint takes away -- to the first thing
  // on the scoreboard it brings.
  function update() {
    const had = root.contains(document.activeElement) ? document.activeElement : null;
    const key = had && (had.id || (had.hasAttribute('data-ledger') && 'ledger'));
    root.innerHTML = store.isPersonal() ? scoreboard() : generalNote();
    if (key) {
      const again = key === 'ledger' || key === 'st-personalize'
        ? root.querySelector('[data-ledger]') : root.querySelector(`#${CSS.escape(key)}`);
      again?.focus({ preventScroll: true });
    }
    ledger.refresh();
  }

  // One listener on the root, which outlives every repaint.
  function onClick(event) {
    if (event.target.closest('[data-ledger]')) ledger.open();
    else if (event.target.closest('#st-personalize')) store.setPersonal(true);
  }
  root.addEventListener('click', onClick);

  update();
  return {
    update,
    destroy() {
      root.removeEventListener('click', onClick);
      ledger.destroy();
    },
  };
}

// The animals table's types, as the tally names them.  Fish feed no
// vendor recipe, so they never show; listed anyway, in case one does.
// Legendaries are a tally of their own, whatever their type.
const ANIMAL_KINDS = [['animal', 'Animals'], ['bird', 'Birds'], ['fish', 'Fish']];

/**
 * The animals you are done hunting: every Pearson, Trapper and Fence
 * recipe made from them crafted, or covered by what you already hold
 * at its vendor.  A legendary is its own hunt, so it is counted and
 * listed apart from the plain animal.  A tally for each kind, then the
 * names of the ones done, or "None yet."
 */
function animalsPanel(animals) {
  const plain = animals.filter((a) => !a.legendary);
  const legendary = animals.filter((a) => a.legendary);
  const tally = (label, group) => progressRow(label,
    group.filter((a) => a.done).length, group.length,
    { aria: `${group.filter((a) => a.done).length} of ${group.length} ${label.toLowerCase()} done` });

  const tallies = [
    ...ANIMAL_KINDS.map(([type, label]) => {
      const kind = plain.filter((a) => a.type === type);
      return kind.length ? tally(label, kind) : '';
    }),
    legendary.length ? tally('Legendary', legendary) : '',
  ].join('');

  return `
    <section class="panel panel-wide">
      <h3>Animals done</h3>
      <p class="note">An animal is done once every Pearson, Trapper and Fence
        recipe made from it is crafted, or you already hold what is left at
        that vendor - nothing more to hunt it for. A green edge: all
        crafted. A plain edge: you hold what is left, still to craft.</p>
      <div class="stat-grid">${tallies}</div>
      ${doneList('Animals and birds', plain)}
      ${doneList('Legendary animals', legendary,
        '<span class="stars stars-legendary" aria-hidden="true"></span>')}
    </section>`;
}

/**
 * One caption's worth of done animals: just the names, in By
 * category's grid, each edged on the left -- green when every recipe
 * is crafted, plain when it is done on what you hold, with crafting
 * still to do.  The caption says Legendary, so the rows need not;
 * `mark` follows it -- the gold stars, for the legendaries.
 */
function doneList(caption, group, mark = '') {
  const rows = group.filter((a) => a.done).map((a) => {
    const crafted = a.made === a.recipes;
    return `<div class="done-row${crafted ? '' : ' held'}">${esc(a.name)}<span
      class="sr-only">${crafted ? ': crafted' : ': held, still to craft'}</span></div>`;
  }).join('');

  return `
    <div class="stat-group">
      <p class="list-label">${esc(caption)}${mark}</p>
      ${rows ? `<div class="stat-grid">${rows}</div>` : '<p class="note">None yet.</p>'}
    </div>`;
}

/** A made/total tally, with its bar -- `mark` the vendor's icon, where there is one, and
 *  the left edge green once every one is made. */
function progressRow(label, made, total, { colour = '', mark = '', aria = '' } = {}) {
  // A row in the vendor's colour keeps it; any other is plain until it
  // is complete, then green, as a done animal's edge is.
  const edge = colour || (total && made === total ? 'complete' : '');
  return tallyRow({
    label, mark, colour: edge, count: made, total, countClass: made ? 'have' : '',
    aria: aria || `${made} of ${total} crafted for ${label}`,
    pct: total ? Math.round((made / total) * 100) : 0,
  });
}
