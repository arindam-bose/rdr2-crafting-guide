// ============================================================
// Stats — your scoreboard, as a page of its own under More.
//
// It was a dialog opened from a tile in Settings; now Settings is
// only controls, and the tally has the room a page gives it.
//
// Your stats count what you own, which General sets aside, so in
// General the page offers the switch in a line --
// no account, no sign-in, the same Personalize the masthead turns on.
//
// Read-only, and repainted on every store change, so a craft logged
// in another tab keeps the numbers true.  Its "Ledger entries" count
// opens the ledger over it.
// ============================================================

import * as store from '../store.js';
import { esc, facts, plural, icon, stationIcon, stationColour, money, tallyRow } from '../render.js';
import { ledgerDialog } from './ledger.js';
import { helpTip } from '../help.js';
import { keepFilters } from './toolbar.js';

// recipes.category is mostly stored singular -- "Hat", not "Hats" -- so
// the Recipes page filter reads as one kind of thing; the things worn
// as a pair (Boots, Chaps, Gloves) are the exception.  A tally here is
// a count of several, so this page pluralises on the way out instead;
// irregular ones (a word ending in a consonant then "y") are listed,
// and so is one with no plural (Camp Decor stays Camp Decor);
// everything else just takes an "s".  A category already plural (Boots,
// or a campfire one such as "Hunting Accessories") is left alone rather
// than doubled up.
const CATEGORY_PLURAL = {
  Accessory: 'Accessories',
  Decor: 'Decor',
};

// By category's vendors, in the order the game's camp leads you to them;
// any other vendor the data grows is listed after them.  Each heads its
// group with its own count -- the vendor's total, in its colour, with no
// bar, so it reads as the group's caption -- and the page needs no By
// vendor tile of its own.
const VENDOR_ORDER = ['station-pearson', 'station-trapper', 'station-fence'];

function pluralCategory(category) {
  if (!category) return category;
  const words = category.split(' ');
  const last = words.pop();
  const plural = last.endsWith('s') ? last : CATEGORY_PLURAL[last] ?? `${last}s`;
  return [...words, plural].join(' ');
}

/** What General shows: the switch, in a line. */
function generalNote() {
  return `
    <section class="restore-offer personalize-offer">
      <p class="note"><strong>Turn on Personalize to see your stats.</strong>
        No sign-in needed.</p>
      <div class="panel-actions">
        <button type="button" class="more-btn" id="st-personalize">Turn on Personalize</button>
      </div>
    </section>`;
}

/** The scoreboard itself, in the tiles Settings uses too. */
function scoreboard() {
  const s = store.stats();
  const animals = store.animalsDone();
  // A legendary is completed once every vendor recipe made from it is
  // crafted -- stricter than Animals done, which also counts one
  // whose remaining recipes are covered by what you hold.
  const legendary = animals.filter((a) => a.legendary);
  const legendaryDone = legendary.filter((a) => a.made === a.recipes).length;

  return `
    <div class="settings stats">
      <section class="panel panel-wide">
        <h3>Overall</h3>
        <dl class="facts">${facts([
          ['Ledger entries', s.entries, 'ledger'],
          ['Materials held', s.materials
            ? `${plural(s.materials, 'kind')} in ${plural(s.places, 'place')}`
            : 'nothing yet'],
          ['Recipes crafted', `${s.made}/${s.vendorRecipes}`],
          ['Spent crafting', money(s.spentCents)],
          ['Outfits completed', `${s.outfitsDone} of ${s.outfits}`],
          ['Legendary animals completed', `${legendaryDone} of ${legendary.length}`],
        ])}</dl>
      </section>

      ${animalsPanel(animals)}

      <section class="panel panel-wide">
        <h3>By category</h3>
        ${[...new Set([...VENDOR_ORDER, ...s.byCategory.map((c) => c.station_id)])].map((id) => {
          const rows = s.byCategory.filter((c) => c.station_id === id);
          const v = s.byVendor.find((x) => x.station_id === id);
          if (!rows.length || !v) return '';
          return `
            <div class="stat-group">
              <p class="demand stat-vendor ${stationColour(v.color)}"
                ><span class="station">${icon(stationIcon(id))}${esc(v.station)}:</span
                ><span class="qty"><span class="${v.made ? 'have' : ''}">${v.made}</span>/${v.total}</span></p>
              <div class="stat-grid">${rows.map((c) =>
                progressRow(pluralCategory(c.category), c.made, c.total)).join('')}</div>
            </div>`;
        }).join('')}
      </section>

      ${outfitsPanel(store.outfits(), s.outfitsDone)}

      ${needsPanel(store.materialsNeeded(), s.byVendor)}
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
    // An outfit's name has no id: it is found again by its outfit.
    const outfit = had?.dataset.outfit;
    const key = had && (had.id || (had.hasAttribute('data-ledger') && 'ledger'));
    root.innerHTML = store.isPersonal() ? scoreboard() : generalNote();
    const again = outfit ? root.querySelector(`[data-outfit="${CSS.escape(outfit)}"]`)
      : key === 'ledger' || key === 'st-personalize' ? root.querySelector('[data-ledger]')
      : key ? root.querySelector(`#${CSS.escape(key)}`) : null;
    again?.focus({ preventScroll: true });
    ledger.refresh();
  }

  // A vendor's shortlist folds; which are open is kept here, since
  // every repaint draws the page afresh.  'toggle' does not bubble,
  // so it is caught on the way down.
  function onToggle(event) {
    const id = event.target.dataset?.needs;
    if (!id) return;
    if (event.target.open) openNeeds.add(id);
    else openNeeds.delete(id);
  }
  root.addEventListener('toggle', onToggle, true);

  // One listener on the root, which outlives every repaint.
  function onClick(event) {
    if (event.target.closest('[data-ledger]')) ledger.open();
    else if (event.target.closest('#st-personalize')) store.setPersonal(true);
    else {
      // An outfit's name opens Recipes on just its pieces: the
      // filters Recipes keeps for the session are set to that alone,
      // so nothing left from an earlier visit hides one of them.
      const outfit = event.target.closest('[data-outfit]')?.dataset.outfit;
      if (!outfit) return;
      keepFilters('recipes', { kind: 'vendor', outfit });
      location.hash = '#/recipes';
    }
  }
  root.addEventListener('click', onClick);

  update();
  return {
    update,
    destroy() {
      root.removeEventListener('click', onClick);
      root.removeEventListener('toggle', onToggle, true);
      ledger.destroy();
    },
  };
}

/**
 * The sixteen outfits, one tally each: its pieces crafted of all it
 * has, edged green once every piece is made -- the same rule Overall's
 * "Outfits completed" counts by.  In By category's grid, so the names
 * line up in columns.  Each name opens Recipes on that outfit.  `done`
 * is Overall's own count, so the two never disagree.
 */
function outfitsPanel(outfits, done) {
  return `
    <section class="panel panel-wide">
      <h3>Outfits</h3>
      <div class="stat-group">
        <p class="demand stat-vendor"
          ><span class="station">Completed:</span
          ><span class="qty"><span class="${done ? 'have' : ''}">${done}</span>/${outfits.length}</span></p>
        <div class="stat-grid">${outfits.map((o) => progressRow(o.name, o.made, o.total,
          { aria: `${o.made} of ${o.total} pieces crafted for ${o.name}`,
            opens: ['outfit', o.id] })).join('')}</div>
      </div>
    </section>`;
}

// The animals table's types, as the tally names them.  Fish feed no
// vendor recipe, so they never show; listed anyway, in case one does.
// Legendaries are a tally of their own, whatever their type, and
// come first, as their list does.
const ANIMAL_KINDS = [['animal', 'Perfect Animals'], ['bird', 'Birds'], ['fish', 'Fish']];

/**
 * The animals you are done hunting: every Pearson, Trapper and Fence
 * recipe made from them crafted, or covered by what you already hold
 * at its vendor.  A legendary is its own hunt, so it is counted and
 * listed apart from the plain animal.  A tally for each kind, then the
 * names of the ones done, legendaries first, or "None yet."
 */
function animalsPanel(animals) {
  const plain = animals.filter((a) => !a.legendary);
  const legendary = animals.filter((a) => a.legendary);
  const tally = (label, group) => progressRow(label,
    group.filter((a) => a.done).length, group.length,
    { aria: `${group.filter((a) => a.done).length} of ${group.length} ${label.toLowerCase()} done` });

  const tallies = [
    legendary.length ? tally('Legendary Animals', legendary) : '',
    ...ANIMAL_KINDS.map(([type, label]) => {
      const kind = plain.filter((a) => a.type === type);
      return kind.length ? tally(label, kind) : '';
    }),
  ].join('');

  return `
    <section class="panel panel-wide">
      <div class="panel-head">
        <h3>Animals done</h3>
        ${helpTip({ id: 'st-animals-help', label: 'About Animals done', text:
          'An animal is done once every Pearson, Trapper and Fence recipe made '
          + 'from it is crafted, or you already hold what is left at that vendor '
          + '- nothing more to hunt it for. A green edge: all crafted. A plain '
          + 'edge: you hold what is left, still to craft.' })}
      </div>
      <div class="stat-grid">${tallies}</div>
      ${doneList('Legendary animals', legendary,
        '<span class="stars stars-legendary" aria-hidden="true"></span>')}
      ${doneList('Perfect animals and birds', plain)}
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
      <p class="list-label ruled">${esc(caption)}${mark}</p>
      ${rows ? `<div class="stat-grid">${rows}</div>` : '<p class="note">None yet.</p>'}
    </div>`;
}

/** A made/total tally, with its bar -- the left edge plain until every
 *  one is made, then green, as a done animal's edge is. */
function progressRow(label, made, total, { aria = '', opens = null } = {}) {
  return tallyRow({
    label, opens, colour: total && made === total ? 'complete' : '',
    count: made, total, countClass: made ? 'have' : '',
    aria: aria || `${made} of ${total} crafted for ${label}`,
    pct: total ? Math.round((made / total) * 100) : 0,
  });
}

// The vendors whose shortlist is open, by station id: for the visit,
// across repaints and trips to other pages.
const openNeeds = new Set();

// A shortlist's groups: the legendaries first, the biggest hunts and
// the fewest of them, then what is caught perfect, what any bird of
// its kind gives, the rest of an animal and what is bought or found.
// The caption names the quality, so a row drops it: Rat Pelt under
// Perfect.
const NEED_GROUPS = [
  { caption: 'Legendary', mark: 'legendary', test: (m) => m.quality === 'Legendary' },
  { caption: 'Perfect', mark: 'perfect', test: (m) => m.quality === 'Perfect' },
  { caption: 'Feathers', test: (m) => m.body_part === 'Feather' },
  { caption: 'Other animal parts', test: (m) => m.source_type === 'animal' },
  { caption: 'Misc. items', test: () => true },
];
const needGroup = (m) => NEED_GROUPS.find((g) => g.test(m));

/**
 * The shortlist: everything crafting every vendor recipe takes, in
 * the full -- a crafted recipe's materials still count, as covered.
 * A tally for all three, then a fold per vendor, its own tally on the
 * fold, the materials inside grouped as NEED_GROUPS says.  A row is
 * edged green once all of it is covered: used, or held at that vendor
 * (the Fence on the Satchel).
 */
function needsPanel(needs, vendors) {
  const sum = (rows, key) => rows.reduce((n, r) => n + r[key], 0);
  const all = { covered: sum(needs, 'covered'), total: sum(needs, 'total') };

  const folds = VENDOR_ORDER.map((id) => {
    const rows = needs.filter((m) => m.station_id === id);
    const v = vendors.find((x) => x.station_id === id);
    if (!rows.length || !v) return '';
    const covered = sum(rows, 'covered');
    const total = sum(rows, 'total');

    const groups = NEED_GROUPS.map((g) => {
      const mine = rows.filter((m) => needGroup(m) === g);
      if (!mine.length) return '';
      return `
        <div class="stat-group">
          <p class="list-label ruled">${esc(g.caption)}${g.mark
            ? `<span class="stars stars-${g.mark}" aria-hidden="true"></span>` : ''}</p>
          <div class="stat-grid">${mine.map((m) => {
            const name = g.mark ? m.name.replace(`${m.quality} `, '') : m.name;
            return `<div class="demand need-row${m.covered === m.total ? ' complete' : ''}"
              ><span class="station">${esc(name)}</span
              ><span class="qty"><span class="sr-only">${m.covered} of ${m.total} covered</span
              ><span aria-hidden="true"><span class="${m.covered ? 'have' : ''}">${m.covered}</span>/${m.total}</span></span></div>`;
          }).join('')}</div>
        </div>`;
    }).join('');

    return `
      <details class="need-fold" data-needs="${esc(id)}"${openNeeds.has(id) ? ' open' : ''}>
        <summary id="st-needs-${esc(id)}" class="demand stat-vendor ${stationColour(v.color)}"
          ><span class="station">${icon(stationIcon(id))}${esc(v.station)}:</span
          ><span class="qty"><span class="${covered ? 'have' : ''}">${covered}</span>/${total}</span
          ><span class="need-count">${plural(rows.length, 'material')}</span></summary>
        ${groups}
      </details>`;
  }).join('');

  return `
    <section class="panel panel-wide">
      <div class="panel-head">
        <h3>Materials needed</h3>
        ${helpTip({ id: 'st-needs-help', label: 'About Materials needed', text:
          'Everything it takes to craft every Pearson, Trapper and Fence recipe. '
          + 'A count is how much is covered: used in what you have crafted, or held '
          + 'where that vendor draws from (the Fence on the Satchel). A green edge: '
          + 'all of it covered. Open a vendor for its list.' })}
      </div>
      <div class="stat-grid">${progressRow('All vendors', all.covered, all.total,
        { aria: `${all.covered} of ${all.total} materials covered` })}</div>
      ${folds}
    </section>`;
}
