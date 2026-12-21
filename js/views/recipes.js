// ============================================================
// Recipes — the catalogue, and the place you craft from.
//
// Two queries feed the whole screen: the list, and every
// ingredient row in one go.  Filtering and grouping happen here
// rather than in SQL, because 255 recipes is nothing and a chip
// should not cost a round trip to the database.
//
// Two tabs, because there are two kinds of recipe.  A vendor recipe
// is made once, at Pearson, the Trapper or the Fence, and is worked
// towards.  A campfire recipe is made at your own fire as often as
// you have the ingredients: it is only ever looked up, never crafted
// or ticked off, and may take any one of several ingredients.
//
// The cards are for scanning.  Crafting and putting back happen in
// the dialog a vendor card opens: crafting spends the
// ingredients from the station's own stock and marks the recipe
// done, as one commit with an undo.
// ============================================================

import * as queries from '../queries.js';
import * as store from '../store.js';
import { esc, empty, nameWith, pager, plural, qualityStars, stationColour,
         stationIcon, stationLabel, stationMark, detailHead, detailDock, detailSection, placeName, traits, crossLink,
         doneMark, markIcon, money, webLink, PAGE } from '../render.js';
import * as nav from '../nav.js';
import * as toolbar from './toolbar.js';
import { toast } from '../toast.js';
import { detailDialog, opensCard } from '../dialog.js';

// What you are still working on comes first; what you have crafted
// after it.
const RANK = { wanted: 0, done: 1 };

// `total_qty` is how many items the recipe swallows, not how many
// kinds: one recipe wanting 15 snake skins is a bigger errand than
// three wanting one pelt each.  `sort_qty` is that, except for a
// campfire recipe in Personalize -- see campfireGap().
const byName = (a, b) => a.name.localeCompare(b.name);

// Ready to craft: a vendor recipe not yet made, with every
// ingredient in the station's stock.
const ready = (r) => !r.repeatable && r.state === 'wanted' && r.satisfied === r.needs;

const KINDS = [
  { id: 'vendor',   title: 'Vendor recipes', repeatable: 0, icon: 'crafting' },
  { id: 'campfire', title: 'Campfire',       repeatable: 1, icon: 'campfire' },
];
const kindOf = (r) => (r.repeatable ? 'campfire' : 'vendor');

const SORTS = {
  materials: {
    label: 'Materials needed',
    fn: (a, b) => a.sort_qty - b.sort_qty || a.total_qty - b.total_qty || byName(a, b),
    ways: { asc: 'Fewest first', desc: 'Most first' },
    start: 'asc',
  },
  name: toolbar.nameSort(byName),
};

export function mount(root) {
  const stations = queries.stations();
  const categories = queries.categories();
  const outfits = queries.outfits();

  // What this list was narrowed to earlier in the session, if anything.
  // A category has to belong to the kept tab: the two share none.
  const { query, ...kept } = toolbar.recallFilters('recipes', {
    station: (v) => v === null || stations.some((s) => s.id === v),
    category: (v) => typeof v === 'string',
    show: (v) => ['all', 'ready', 'done'].includes(v),
    kind: (v) => KINDS.some((k) => k.id === v),
    outfit: (v) => v === '' || outfits.some((o) => o.id === v),
  });
  const state = { search: '', station: null, category: '', outfit: '', show: 'all',
                  kind: KINDS[0].id, shown: PAGE,
                  ...kept,
                  ...toolbar.restoreSort('recipes', SORTS,
                                         { sort: 'name', dir: 'asc' }) };
  const repeatable = KINDS.find((k) => k.id === state.kind).repeatable;
  if (!categories.some((c) => c.category === state.category && c.repeatable === repeatable)) {
    state.category = '';
  }
  // Reference data, read once: the plants behind each plant ingredient,
  // so "red sage" still finds what takes Sage, as it does on Materials.
  const plantNames = new Map([...groupBy(queries.materialPlants(), (p) => p.ingredient_id)]
    .map(([id, plants]) => [id, plants.map((p) => p.name)]));
  const categoryOptions = Object.fromEntries(KINDS.map((k) => [k.id,
    categories.filter((c) => c.repeatable === k.repeatable)
      .map((c) => ({ value: c.category, label: c.category }))]));

  root.innerHTML = `
    <div class="view-head">
    <div class="toolbar">
      ${toolbar.searchBox('r-search', 'Search a recipe, set or material…')}
      ${toolbar.categoryFilter('r-category')}
      ${toolbar.allChip('r-all')}
      ${toolbar.chipRow('r-stations', 'station',
        stations.map((s) => ({ value: s.id, label: s.name, icon: stationIcon(s.id) })),
        state.station)}
      ${toolbar.chipRow('r-show', 'show', [
        { value: 'ready', label: 'Ready to craft' },
        { value: 'done', label: 'Crafted' },
      ], state.show)}
      ${toolbar.sortControl('r', SORTS, 'Sort recipes by', state.sort)}
      ${toolbar.clearFilters('r-clear')}
      <span class="count" id="r-count"></span>
    </div>
    ${toolbar.tabRow('r-kinds', 'kind', KINDS, { selected: state.kind })}
    </div>
    <div class="gallery" id="r-gallery"></div>
    <div id="r-pager"></div>`;

  const gallery = root.querySelector('#r-gallery');
  const count = root.querySelector('#r-count');
  const showChips = root.querySelector('#r-show');
  const stationChips = root.querySelector('#r-stations');
  const allChips = root.querySelector('#r-all');
  const categorySelect = root.querySelector('#r-category');
  // The outfits share the category menu, under a heading of their own
  // on the vendor tab: picking one is picking it instead of a category.
  const outfitOptions = outfits.map((o) => ({ value: o.id, label: o.name }));
  const outfitIds = new Set(outfits.map((o) => o.id));
  const kindTabs = root.querySelector('#r-kinds');
  const pagerBox = root.querySelector('#r-pager');
  const dirButton = root.querySelector('#r-dir');

  // Anything that changes what is in the list starts it over at the
  // first page; crafting something does not, so you keep your place.
  function refilter() {
    state.shown = PAGE;
    update();
  }

  const searchInput = root.querySelector('#r-search');
  toolbar.wirePager(pagerBox, state, update);
  toolbar.wireSearch(searchInput, state, refilter, query);
  toolbar.wireSort(root, 'r', SORTS, state, refilter, 'recipes');
  const markRules = toolbar.wireRules(root.querySelector('.toolbar'));
  const clearButton = root.querySelector('#r-clear');
  toolbar.wireClearFilters(clearButton, searchInput, () => {
    state.category = '';
    state.outfit = '';
    state.station = null;
    state.show = 'all';
  });

  const paintChips = toolbar.wireFilterChips(allChips, [
    { el: stationChips, attr: 'station', off: null },
    { el: showChips, attr: 'show', off: 'all' },
  ], state, () => {
    // A vendor or state chip that leaves the chosen category with
    // nothing in it lets the category go (update() checks), so the
    // menu never holds a pick it no longer offers.  A search does not:
    // a half-typed word can match nothing for a keystroke, and the
    // category should still be there when the word is finished.
    chipsChanged = true;
    refilter();
  });
  let chipsChanged = false;

  categorySelect.addEventListener('change', (event) => {
    const picked = event.target.value;
    state.outfit = outfitIds.has(picked) ? picked : '';
    state.category = state.outfit ? '' : picked;
    refilter();
  });

  // The two kinds share no category, so a category chosen on one tab
  // is dropped on the way to the other -- and an outfit, which only
  // the vendor tab has.
  toolbar.wireTabs(kindTabs, 'kind', state, () => {
    state.category = '';
    state.outfit = '';
    refilter();
  });

  // Through the address, not straight to the dialog: a recipe opened
  // by tapping its card and one opened by a link from a material are
  // then the same thing, and Back shuts either.
  gallery.addEventListener('click', (event) => {
    const id = event.target.closest('.card')?.dataset.recipe;
    if (id && opensCard(event)) nav.open('recipes', id);
  });

  // The whole list, not the visible page: crafting a recipe can
  // filter it out of the gallery, and the dialog should stay put.
  let lastAll = [];

  const detail = detailDialog({
    route: 'recipes',

    render(id) {
      const r = lastAll.find((x) => x.id === id);
      return r ? recipeDetail(r, store.isPersonal()) : null;
    },
    onClick(event, id) {
      const button = event.target.closest('[data-act]');
      const r = lastAll.find((x) => x.id === id);
      if (button && !button.disabled && r) return act(button.dataset.act, r.id, r.name);
    },
  });

  // Said out loud when the write fails, as the material dialog's
  // steppers do: the store has already put things back as they were.
  async function act(action, recipeId, name) {
    try {
      if (action === 'craft') {
        await store.craft(recipeId);
        toast(`Crafted ${name}`, { label: 'Undo', run: () => store.uncraft(recipeId) });
      } else if (action === 'uncraft') {
        await store.uncraft(recipeId);
        toast(`${name} is wanted again`);
      }
    } catch (err) {
      console.error(err);
      toast('Could not save that - try again.');
    }
  }

  function update() {
    toolbar.keepFilters('recipes', { query: searchInput.value, station: state.station,
                                     category: state.category, outfit: state.outfit,
                                     show: state.show, kind: state.kind });
    const personal = store.isPersonal();
    const vendor = state.kind === 'vendor';

    // Vendors and progress mean nothing at your own fire.
    stationChips.hidden = !vendor;
    showChips.hidden = !personal || !vendor;
    paintChips();
    // The chips only narrow where they show: vendor recipes, and the
    // state chips in Personalize only.
    clearButton.hidden = !(state.search || state.category || state.outfit
                           || (vendor && state.station)
                           || (personal && vendor && state.show !== 'all'));
    markRules();

    const ingredients = groupBy(queries.recipeIngredients(), (i) => i.recipe_id);
    const all = queries.recipeList().map((r) => {
      const withIngredients = { ...r, ingredients: ingredients.get(r.id) ?? [] };
      withIngredients.sort_qty = personal && r.repeatable
        ? campfireGap(withIngredients) : r.total_qty;
      return withIngredients;
    });

    lastAll = all;
    // Every filter but the category, in one pass: the categories on
    // offer are what that lets through on this tab, and the matches
    // are the same list narrowed to the one chosen.
    // The outfits on offer are the same: those with a piece among them.
    const loose = all.filter((r) => matches(r, state, personal, plantNames));
    const here = loose.filter((r) => kindOf(r) === state.kind);
    const present = new Set(here.map((r) => r.category));
    const presentOutfits = new Set(here.map((r) => r.set_id));
    if (chipsChanged && state.category && !present.has(state.category)) state.category = '';
    if (chipsChanged && state.outfit && !presentOutfits.has(state.outfit)) state.outfit = '';
    chipsChanged = false;
    toolbar.fillCategories(categorySelect, categoryOptions[state.kind], present,
      state.outfit || state.category,
      vendor ? { label: 'Outfits', options: outfitOptions, present: presentOutfits } : null);
    const matched = state.category ? loose.filter((r) => r.category === state.category)
      : state.outfit ? loose.filter((r) => r.set_id === state.outfit)
      : loose;

    const counts = toolbar.countTabs(kindTabs, 'kind', KINDS, matched, kindOf);

    const list = matched.filter((r) => kindOf(r) === state.kind);

    // Crafted sinks to the bottom whatever the field.
    const chosen = toolbar.comparator(SORTS, state);
    list.sort(personal
      ? (a, b) => RANK[a.state] - RANK[b.state] || chosen(a, b)
      : chosen);

    toolbar.paintDir(dirButton, SORTS, state);

    gallery.innerHTML = list.length
      ? list.slice(0, state.shown).map((r) => card(r, personal)).join('')
      : empty(toolbar.elsewhere(KINDS, state.kind, counts)
              || 'Nothing matches those filters.');
    pagerBox.innerHTML = pager(state.shown, list.length);

    const readyCount = personal && vendor ? all.filter(ready).length : 0;
    count.textContent = plural(list.length, 'recipe')
      + (readyCount ? ` - ${readyCount} ready` : '');

    detail.refresh();
  }

  update();
  return { update, focus: detail.focus, destroy: detail.destroy };
}

/**
 * How far a campfire recipe is from being made from the Satchel: need
 * less have, taken at its tightest slot.  Zero or under means you can
 * make it now -- Coffee wanting one Ground Coffee with four in hand is
 * -3 -- and nothing marks a campfire recipe made, so sorting on this
 * is what puts what you can cook tonight at the top.
 *
 * The tightest slot rather than the sum: four spare Sage do not make
 * up for the Yarrow you lack.  A slot of alternatives counts the one
 * you hold most of, since it cannot be filled from a mix.
 */
function campfireGap(r) {
  let worst = -Infinity;
  for (const options of slots(r)) {
    const have = Math.max(...options.map((o) => o.have));
    worst = Math.max(worst, options[0].qty - have);
  }
  // No ingredients to measure is not "ready": it sorts last.
  return Number.isFinite(worst) ? worst : Infinity;
}

/**
 * How many of a campfire recipe the Satchel makes as it stands: each
 * slot's holding divided by what it takes, rounded down, and the
 * smallest of those.  Minty Pork at 2 Tender Pork Loin and 1 Wild Mint,
 * with 5 and 3 in hand, is min(2, 3) = 2.  A slot of alternatives counts
 * the one you hold most of, since it cannot be filled from a mix -- the
 * same rule as campfireGap().  Null for a recipe with no ingredients.
 */
function canMake(r) {
  const each = slots(r).map((options) =>
    Math.max(...options.map((o) => Math.floor(o.have / o.qty))));
  // Never under zero: a stock taken below nothing (an old batch undone
  // after its items were spent) still makes none, not "-3".
  return each.length ? Math.max(0, Math.min(...each)) : null;
}

/** "You can make 2", under a rule at the foot of a campfire card. */
function canMakeLine(r) {
  const n = canMake(r);
  if (n === null) return '';
  return `<p class="can-make${n ? ' ready' : ''}">${canMakeWords(n)}</p>`;
}

function canMakeWords(n) {
  return n ? `You can make ${n}` : 'You can make none yet';
}

/** `rows` gathered into lists by `key(row)`, in the order each key first appears. */
function groupBy(rows, key) {
  const groups = new Map();
  for (const row of rows) {
    const k = key(row);
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(row);
  }
  return groups;
}

/**
 * Everything but the tab and the category or outfit: the tabs count
 * what matches on each side, and update() offers and narrows by the
 * category or outfit.
 * The vendor chips and the progress chips are hidden on the campfire
 * tab, so they only ever narrow vendor recipes.
 */
function matches(r, state, personal, plantNames) {
  if (!r.repeatable) {
    if (state.station && r.station_id !== state.station) return false;
  }

  if (personal && !r.repeatable) {
    if (state.show === 'ready' && !ready(r)) return false;
    if (state.show === 'done' && r.state !== 'done') return false;
  }

  if (state.search) {
    const haystack = [r.name, r.category, r.set_name, r.station, r.description,
                      ...r.ingredients.map((i) => i.name),
                      ...r.ingredients.flatMap((i) => plantNames.get(i.ingredient_id) ?? [])]
      .filter(Boolean).join(' ').toLowerCase();
    if (!haystack.includes(state.search)) return false;
  }
  return true;
}

// ------------------------------------------------------------
// the card
// ------------------------------------------------------------

function card(r, personal) {
  const colour = stationColour(r.color);
  const crafted = personal && r.state === 'done';

  // The name is a real button, so the card opens from the keyboard
  // too; a click anywhere else on the card is forwarded to it.  The
  // station goes inside it: a button is a box, and a name that wraps
  // widens it to the whole line, so anything after it would drop to a
  // line of its own even with room beside the last word.  nameWith
  // keeps it with that word when there is none.  Crafted gets the
  // checkbox, held apart from the name so a long one wrapping never
  // drags it down with it.
  return `
    <article class="card recipe ${colour}${crafted ? ' crafted' : ''}"
             data-recipe="${esc(r.id)}">
      <header class="recipe-head">
        <div class="card-title">
          <h3><button type="button" class="card-open" data-open
                aria-haspopup="dialog">${nameWith(r.name,
            stationMark(r.station_id, r.station, r.color))}</button></h3>
          ${crafted ? doneMark('Crafted') : ''}
        </div>
        <span class="price">${r.price_cents ? priceLabel(r) : ''}</span>
      </header>

      ${buff(r.description)}

      ${r.ingredients.length ? `
        <p class="list-label card-label">Ingredients</p>
        <ul class="ingredients">
          ${slots(r).map((s) => slotLine(s, tally(r, personal))).join('')}
        </ul>` : ''}

      ${personal && r.repeatable ? canMakeLine(r) : ''}
    </article>`;
}

/**
 * A vendor's price is what the item costs to make; a campfire recipe's
 * is what the recipe itself cost to buy, once, so it says so.
 */
function priceLabel(r) {
  return r.repeatable ? `Recipe ${money(r.price_cents)}` : money(r.price_cents);
}

/**
 * A recipe's ingredients as slots: each slot one ingredient, or the
 * alternatives any one of which will do.  Vendor recipes keep the
 * alphabetical order they have always had; a campfire recipe keeps
 * the order it is written in, main ingredient first.
 */
function slots(r) {
  const list = [...groupBy(r.ingredients, (i) => i.slot).entries()];
  if (r.repeatable) list.sort(([a], [b]) => a - b);
  return list.map(([, options]) => options);
}

/**
 * One slot.  A single ingredient is the line it always was.  A choice
 * shows every option, with how many of each you hold in personal mode;
 * the tick means one of them alone covers the amount, since a slot
 * cannot be filled half with one and half with another.
 */
function slotLine(options, personal) {
  if (options.length === 1) return ingredient(options[0], personal);

  const { qty } = options[0];
  const names = options.map((o) => `${crossLink('materials', o.ingredient_id, o.name)}${
    personal ? ` <span class="opt-have">(${o.have})</span>` : ''}`).join(' / ');
  const what = `<span class="what"><span class="any-of">any of</span> ${names}</span>`;

  if (!personal) {
    return `<li class="any"><span class="qty">${qty}x</span>${what}</li>`;
  }

  const covered = options.some((o) => o.satisfied);
  return `
    <li class="any ${covered ? 'have' : 'short'}">
      ${markIcon(covered)}
      <span class="qty">${qty}x</span>
      ${what}
      <span class="tally"></span>
    </li>`;
}

/**
 * The buff text.  Most recipes have one line of it; the saddles have five,
 * stored one per line since the build stopped keeping Notion's bullets.
 * A list is what that always was, so it is marked up as one -- and the
 * marker becomes a CSS hyphen, which the page's typewriter face can draw.
 */
function buff(description) {
  const lines = buffLines(description);
  if (!lines.length) return '';
  if (lines.length < 2) return `<p class="buff">${esc(lines[0])}</p>`;

  return `<ul class="buff">${lines.map((l) => `<li>${esc(l)}</li>`).join('')}</ul>`;
}

function buffLines(description) {
  return (description ?? '').split('\n').map((line) => line.trim()).filter(Boolean);
}

/**
 * Whether an ingredient list shows ticks and tallies.  Not once the
 * recipe is crafted: its ingredients were spent making it, and a row
 * of red crosses under something already made reads as a shortfall.
 */
function tally(r, personal) {
  return personal && r.state !== 'done';
}

function ingredient(i, personal) {
  const badge = qualityStars(i.quality);
  const name = crossLink('materials', i.ingredient_id, i.name);

  if (!personal) {
    return `<li><span class="qty">${i.qty}x</span>
              <span class="what">${name}${badge}</span></li>`;
  }

  return `
    <li class="${i.satisfied ? 'have' : 'short'}">
      ${markIcon(i.satisfied)}
      <span class="qty">${i.qty}x</span>
      <span class="what">${name}${badge}</span>
      <span class="tally">${i.have}/${i.qty}</span>
    </li>`;
}

// ------------------------------------------------------------
// the detail dialog
// ------------------------------------------------------------

/**
 * The same recipe, opened: what it is, what it does, what it takes,
 * and what you can do about it -- craft it, or once crafted, put it
 * back.
 */
function recipeDetail(r, personal) {
  if (r.repeatable) return campfireDetail(r, personal);

  return `
    ${detailHead('Recipe', r.name, personal ? craftedSwitch(r) : '')}
    ${traits([
      ['Type', webLink(r.link, r.category)],
      ['Vendor', stationLabel(r.station_id, r.station)],
      ['Set', esc(r.set_name)],
      ['Price', r.price_cents && money(r.price_cents)],
    ])}
    ${descriptionSection(r)}
    ${detailSection('Ingredients', r.ingredients.length && `
      <ul class="ingredients detail-ingredients">
        ${slots(r).map((s) => slotLine(s, tally(r, personal))).join('')}
      </ul>`)}
    ${personal ? detailDock(craftRow(r)) : ''}`;
}

/**
 * A campfire recipe, opened.  Nothing to switch and nothing to craft:
 * it is made at your own fire, as often as you like, and the app
 * keeps no count of it.  What you hold is what is in your Satchel.
 */
function campfireDetail(r, personal) {
  const choice = r.ingredients.length > slots(r).length;

  return `
    ${detailHead('Campfire recipe', r.name)}
    ${traits([
      ['Type', webLink(r.link, r.category)],
      ['Made at', stationLabel(r.station_id, r.station)],
      ['Recipe cost', r.price_cents && money(r.price_cents)],
    ])}
    ${descriptionSection(r)}
    ${detailSection('Ingredients', r.ingredients.length && `
      <ul class="ingredients detail-ingredients">
        ${slots(r).map((s) => slotLine(s, personal)).join('')}
      </ul>
      ${choice ? `<p class="hint">"Any of" means all of one kind: the amount
        cannot be made up from a mix.</p>` : ''}`)}
    ${detailSection('Comments', `<p class="hint">Made at your own campfire, as
      often as you have the ingredients${personal
        ? `. The counts are what is in ${esc(placeName(r.location_id, r.location))}.`
        : '.'}</p>${personal ? canMakeLine(r) : ''}`)}`;
}

/** A dialog's buff lines, one stat to a line; nothing when it has none. */
function descriptionSection(r) {
  const buffs = buffLines(r.description);
  return detailSection('Description', buffs.length && `
    <ul class="detail-list detail-buffs">
      ${buffs.map((b) => `<li>${buffLine(b)}</li>`).join('')}
    </ul>`);
}

/**
 * "Stamina Drain Rate: -50%" reads best as a stat and its value, the
 * value set apart so a column of them can be scanned.  A line with no
 * colon -- most one-line buffs are a sentence -- is left as it is.
 */
function buffLine(line) {
  const at = line.lastIndexOf(':');
  if (at < 1 || at === line.length - 1) return `<span class="stat">${esc(line)}</span>`;

  return `<span class="stat">${esc(line.slice(0, at))}</span>
          <span class="value">${esc(line.slice(at + 1).trim())}</span>`;
}

/**
 * The switch in the corner, once a recipe is made.  Two-sided, with
 * both words showing, so it reads the same whichever way it is set:
 *
 *   Put back  [--o]  Crafted     off refunds the ingredients
 *
 * Nothing until then: the Craft button is how a recipe gets made.
 */
function craftedSwitch(r) {
  if (r.state !== 'done') return '';
  const why = `Put it back: refund the ingredients to ${placeName(r.location_id, r.location)} and want it again`;

  return `
    <button type="button" class="crafted-switch" role="switch" aria-checked="true"
            data-act="uncraft" data-key="switch" title="${esc(why)}"
            aria-label="Crafted">
      <span class="side off" aria-hidden="true">Put back</span>
      <span class="track" aria-hidden="true"><i></i></span>
      <span class="side on" aria-hidden="true">Crafted</span>
    </button>`;
}

/**
 * The Craft button, with the reason it is off written beside it
 * rather than hidden in a tooltip a phone cannot show.
 */
function craftRow(r) {
  const craftable = ready(r);

  const why = craftable
    ? `Spends these from ${esc(placeName(r.location_id, r.location))} and marks it made.`
    : r.state === 'done'
      ? 'Already crafted. Switch to Put back to undo it.'
      : `Still need ${esc(shortfall(r))}.`;

  return `
    <div class="craft-row">
      <p class="craft-why${craftable ? ' ready' : ''}">${why}</p>
      <button type="button" class="craft-btn" data-act="craft" data-key="craft"
              ${craftable ? '' : 'disabled'}>Craft</button>
    </div>`;
}

/** "1x Perfect Deer Pelt, 2x Perfect Ox Hide" — what is still missing. */
function shortfall(r) {
  const missing = r.ingredients
    .filter((i) => !i.satisfied)
    .map((i) => `${i.qty - i.have}x ${i.name}`);

  return missing.length > 2
    ? `${missing.slice(0, 2).join(', ')} and ${missing.length - 2} more`
    : missing.join(', ');
}
