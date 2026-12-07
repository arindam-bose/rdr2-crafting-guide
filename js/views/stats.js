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

/** The scoreboard itself, in Settings' tiles. */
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

      ${animalsPanel(s.animals)}

      <section class="panel panel-wide">
        <h3>By category</h3>
        <div class="stat-grid">${
          s.byCategory.map((c) =>
            progressRow(pluralCategory(c.category), c.made, c.total)).join('')
        }</div>
      </section>
    </div>`;
}

export function mount(root) {
  const ledger = ledgerDialog();

  function update() {
    root.innerHTML = store.isPersonal() ? scoreboard() : generalNote();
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
const ANIMAL_KINDS = [['animal', 'Animals'], ['bird', 'Birds'], ['fish', 'Fish']];

/**
 * The animals you are done hunting: every Pearson, Trapper and Fence
 * recipe made from them crafted.  A tally for each kind, then the
 * names of the ones done, or what "done" means while there are none.
 */
function animalsPanel(animals) {
  const done = animals.filter((a) => a.done);
  const tallies = ANIMAL_KINDS.map(([type, label]) => {
    const kind = animals.filter((a) => a.type === type);
    return kind.length
      ? progressRow(label, kind.filter((a) => a.done).length, kind.length)
      : '';
  }).join('');

  return `
    <section class="panel panel-wide">
      <h3>Animals done</h3>
      <p class="note">An animal is done once every Pearson, Trapper and Fence
        recipe made from it is crafted - nothing left to hunt it for.</p>
      <div class="stat-grid">${tallies}</div>
      ${done.length
        ? `<ul class="done-animals">${done.map((a) => `
            <li title="${esc(plural(a.recipes, 'recipe'))} crafted">${esc(a.name)}</li>`).join('')}
          </ul>`
        : '<p class="note">None yet.</p>'}
    </section>`;
}

/** A made/total tally, with its bar -- `mark` the vendor's icon, where there is one. */
function progressRow(label, made, total, { colour = '', mark = '' } = {}) {
  return tallyRow({
    label, mark, colour, count: made, total, countClass: made ? 'have' : '',
    aria: `${made} of ${total} crafted for ${label}`,
    pct: total ? Math.round((made / total) * 100) : 0,
  });
}
