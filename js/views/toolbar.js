// ============================================================
// The toolbar, shared by Materials and Recipes -- and its search
// box, category filter and sort by Inventory too.
//
// The screens list different things, but they list them the same
// way: a search box, a category under "Filters", chips that pick one
// thing, chips that narrow to a subset, a sort field with a
// direction, rules between those groups, and a pager under the
// cards.  All of that was once written twice, which is how the two
// drifted -- one grew "Show less", the other did not.
//
// Each function here is either markup or wiring, never both, so
// a view still reads as "build this, then listen for that".
// ============================================================

import { esc, icon, KIND_LABEL, MISC_KINDS, PAGE } from '../render.js';
import * as prefs from '../prefs.js';

// ------------------------------------------------------------
// markup
// ------------------------------------------------------------

export function searchBox(id, placeholder) {
  return `
    <div class="search-wrap">
      <input type="search" class="search" id="${esc(id)}"
             placeholder="${esc(placeholder)}"
             autocomplete="off" spellcheck="false">
      <button type="button" class="search-clear detail-close" data-clear
              tabindex="-1" aria-label="Clear search" title="Clear search (Esc)"
              aria-keyshortcuts="Escape" hidden>&times;</button>
    </div>`;
}

/**
 * Clear, after the sort: everything that narrows the list,
 * undone in one tap.  Hidden until something does narrow it.
 */
export function clearFilters(id) {
  return `
    <button type="button" class="clear-filters" id="${esc(id)}" hidden
            aria-label="Clear filters" title="Clear the search, category and chips">Clear</button>`;
}

/**
 * The category dropdown, under the word that heads the filters.  Its
 * options are filled later, by fillCategories, from what the other
 * filters leave.
 */
export function categoryFilter(id) {
  return `
    <div class="filter">Filters
      <select class="select" id="${esc(id)}" aria-label="Category"></select>
    </div>`;
}

/**
 * A row of chips.  `attr` is the data attribute they carry, which
 * is also the key the wiring writes on the view's state.  A chip
 * with an `icon` -- one of the merchant stations -- draws it before
 * the label; the rest draw none.  The chip whose value is `current`
 * starts pressed.  All is not one of them: it has a group of its own
 * (allChip), as it stands over every row.
 *
 *   chipRow('m-stations', 'station',
 *           [{ value: 'pearson', label: 'Pearson', icon: … }, …], state.station)
 */
export function chipRow(id, attr, chips, current = null) {
  return `
    <div class="chips" id="${esc(id)}">
      ${chips.map((c) => `
        <button class="chip" data-${esc(attr)}="${esc(c.value)}"
                aria-pressed="${(c.value || null) === current}"
          >${icon(c.icon)}${esc(c.label)}</button>`).join('')}
    </div>`;
}

/**
 * The All chip that leads a toolbar's filter groups, in a group of its
 * own -- drawn with a double rule before it (app.css), since it stands
 * over every group after it rather than beside them.
 */
export function allChip(id) {
  return `
    <div class="chips chips-all" id="${esc(id)}">
      <button class="chip" data-all="all" aria-pressed="true">All</button>
    </div>`;
}

/**
 * Tabs across the top of a page, each with room for a count of the
 * matches it holds.  `tabs` are { id, title, icon }, the icon optional
 * and drawn before the title.  `selected` starts chosen, the first tab
 * unless it says otherwise; `counts: false` leaves the count out, for
 * tabs that are places rather than shares of a search.
 *
 *   tabRow('r-kinds', 'kind', [{ id: 'vendor', title: 'Vendor recipes' }, …])
 */
export function tabRow(id, attr, tabs, { selected = tabs[0]?.id, counts = true } = {}) {
  return `
    <div class="segmented" role="tablist" id="${esc(id)}">
      ${tabs.map((t) => `
        <button role="tab" data-${esc(attr)}="${esc(t.id)}" aria-selected="${t.id === selected}">
          ${icon(t.icon)}${esc(t.title)}${counts ? '<span class="tab-count"></span>' : ''}</button>`).join('')}
    </div>`;
}

/**
 * The sort field and the button that reverses it.
 *
 * `current` has to be marked selected: without it the browser shows
 * whichever option happens to be first, which is not necessarily the
 * one the view is sorting by -- the control then says one thing while
 * the list does another.
 */
export function sortControl(id, sorts, label, current) {
  return `
    <div class="sort">Sort
      <select class="select" id="${esc(id)}-sort" aria-label="${esc(label)}">
        ${Object.entries(sorts).map(([value, s]) => `
          <option value="${esc(value)}"${value === current ? ' selected' : ''}
            >${esc(s.label)}</option>`).join('')}
      </select>
      <button type="button" class="sort-dir" id="${esc(id)}-dir"></button>
    </div>`;
}

// ------------------------------------------------------------
// remembering the sort
//
// How you like a list ordered is a preference, not a filter: it
// says nothing about what you are looking for, so unlike the search
// box and the chips -- kept for the session alone, below -- it is
// worth carrying between visits, and in a backup.
// ------------------------------------------------------------

/**
 * The sort last used on this screen, or `fallback` if there is none
 * we can still honour.  A stored field that no longer exists -- a
 * rename, an older build -- falls back rather than throwing.
 */
export function restoreSort(name, sorts, fallback) {
  const [sort, dir] = (prefs.get(prefs.sortKey(name)) ?? '').split(':');
  if (!Object.hasOwn(sorts, sort)) return fallback;
  return { sort, dir: dir === 'asc' || dir === 'desc' ? dir : sorts[sort].start };
}

// ------------------------------------------------------------
// remembering the filters, for the session
//
// The search box, the tab, the chips and the category, kept while
// the tab is open (prefs.sessionFilters), so a trip to another page
// and back does not throw away what you had narrowed the list to.
// Each value is checked on the way back in: a station or category
// that is not there any more is dropped, not trusted.
// ------------------------------------------------------------

/**
 * The filters `name` kept this session that still pass their check.
 * `checks` maps each field to a test of a kept value; a field that
 * fails it, or was never kept, is left out, so the view's default
 * stands.  A kept search is always offered, as `query`: the text as
 * typed, for the box, rather than the lowercased `state.search`.
 */
export function recallFilters(name, checks) {
  const kept = prefs.sessionFilters(name);
  const found = {};
  for (const [field, ok] of Object.entries({ query: isText, ...checks })) {
    if (Object.hasOwn(kept, field) && ok(kept[field])) found[field] = kept[field];
  }
  return found;
}

const isText = (value) => typeof value === 'string';

/** Keep `filters` for `name` until the tab is closed. */
export const keepFilters = (name, filters) => prefs.keepSessionFilters(name, filters);

// ------------------------------------------------------------
// wiring
//
// Each takes the view's `state` and the callback that reruns the
// list, so the view decides whether a change starts the pages
// over.  None of them render.
// ------------------------------------------------------------

/**
 * `query` is a search kept from earlier in the session (recallFilters),
 * put back in the box and the state before the clear button is wired,
 * so it starts out showing.
 */
export function wireSearch(input, state, onChange, query = '') {
  input.value = query;
  state.search = query.trim().toLowerCase();
  input.addEventListener('input', () => {
    state.search = input.value.trim().toLowerCase();
    onChange();
  });
  wireClear(input);
}

/**
 * The × beside a search box: shown only once there is something to
 * clear.  A click empties the box and fires a real `input` event
 * rather than calling back into the view directly, so it runs
 * through the exact same listener a keystroke would have -- state
 * and all -- instead of a second path that could clear the box
 * without clearing `state.search` to match.
 */
function wireClear(input) {
  const clear = input.parentElement.querySelector('[data-clear]');
  if (!clear) return;

  const sync = () => { clear.hidden = !input.value; };
  input.addEventListener('input', sync);

  clear.addEventListener('click', () => {
    input.value = '';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.focus();
  });

  // Esc does what the × does, through the same click.  Chrome, Edge and
  // Safari clear a search box on Esc by themselves; Firefox does not,
  // so the page does it in every browser and keeps the browser's own
  // out of the way.  Ctrl+Del was the first thought, but in a text box
  // it already deletes the next word, and neither a Mac nor a phone's
  // keyboard has the key.  An empty box lets Esc go on its way, and so
  // does an input method composing a word (Japanese, Chinese, Korean):
  // that Esc only cancels the word, not the whole search.
  input.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape' || event.isComposing || !input.value) return;
    event.preventDefault();
    clear.click();
  });

  sync();
}

/**
 * Clear: `reset()` puts the view's own filters back -- the
 * category, the vendor and state chips -- then the search box is
 * emptied through a real `input` event, as its × does, so the search
 * state, the × and the refilter all follow from the one listener.
 * The sort and the tab stay: they arrange the list, not narrow it.
 */
export function wireClearFilters(button, input, reset) {
  button.addEventListener('click', () => {
    reset();
    input.value = '';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    // The button hides itself now nothing is set; focus goes to the
    // search box, as the × sends it, rather than falling to the page.
    input.focus();
  });
}

/** Make `value` the chosen tab, on screen and in the state. */
export function selectTab(el, attr, state, value) {
  state[attr] = value;
  for (const t of el.children) {
    t.setAttribute('aria-selected', String(t.dataset[attr] === value));
  }
}

/** Pick a tab.  `onChange` runs only when the tab actually changes. */
export function wireTabs(el, attr, state, onChange) {
  el.addEventListener('click', (event) => {
    const tab = event.target.closest(`[data-${attr}]`);
    if (!tab || tab.dataset[attr] === state[attr]) return;
    selectTab(el, attr, state, tab.dataset[attr]);
    onChange();
  });
}

/**
 * Share the matches out between the tabs: each tab shows how many it
 * holds, so a search that landed on another tab is visible rather than
 * lost.  Returns the counts, keyed by tab id.
 *
 * A count that changes flashes, so the eye is drawn to a tab you are
 * not on when a search fills or empties it.  The first fill, as the
 * page opens, is not a change and stays still.
 */
export function countTabs(el, attr, tabs, items, tabOf) {
  const counts = {};
  for (const t of tabs) {
    counts[t.id] = items.filter((x) => tabOf(x) === t.id).length;
    const badge = el.querySelector(`[data-${attr}="${t.id}"] .tab-count`);
    const before = badge.textContent;
    badge.textContent = counts[t.id];
    if (before !== '' && before !== String(counts[t.id])) flash(badge);
  }
  return counts;
}

/**
 * Replay the count's flash from the start, even mid-way through one,
 * and drop the class at the end so the count settles back to its own
 * colour.
 */
function flash(badge) {
  badge.classList.remove('changed');
  void badge.offsetWidth;            // restart the animation
  badge.classList.add('changed');
  badge.addEventListener('animationend', () => badge.classList.remove('changed'),
                         { once: true });
}

/**
 * The category filter Materials and Inventory share: every body part,
 * and the kinds of material that have none -- the Misc. Items -- named
 * as their dialogs name them, all in one alphabetical list.  A kind's
 * value is one no body part can collide with, since those come from
 * the data.
 */
const kind = (type) => ({ value: `:${type}`, type, label: KIND_LABEL[type] });
export const MISC_CATEGORIES = MISC_KINDS.map(kind);

// Plant as one category too, for Inventory, whose list mixes every
// kind of material.  Materials leaves it out: Plants is a tab there.
const PLANT_KIND = kind('plant');

export function categoryOptions(bodyParts, { plants = false } = {}) {
  return [...bodyParts.map((p) => ({ value: p, label: p })),
          ...(plants ? [PLANT_KIND] : []), ...MISC_CATEGORIES]
    .sort((a, b) => a.label.localeCompare(b.label));
}

/** The entry a material falls under: its Misc. Items kind, Plant, or
 *  its body part. */
export const categoryOf = (m) =>
  [PLANT_KIND, ...MISC_CATEGORIES].find((k) => k.type === m.source_type)?.value
    ?? m.body_part;

/**
 * The Name sort every list offers, given how that list compares two
 * of its rows by name.
 */
export const nameSort = (byName) => ({
  label: 'Name',
  fn: byName,
  ways: { asc: 'A\u2013Z', desc: 'Z\u2013A' },
  start: 'asc',
});

/** Legendary first: it is the rarest and the most annoying to go get. */
const QUALITY_RANK = { Legendary: 0, Perfect: 1 };
export const qualityRank = (m) => QUALITY_RANK[m.quality] ?? 2;

/**
 * Fill a category select with only the categories something matching
 * the other filters falls under -- search "elk" and it offers Antler,
 * Pelt and Meat, not every body part there is.  `options` is the full
 * list, { value, label }, in the order it should show; `present` the
 * values to keep.  The chosen one stays even when nothing is left in
 * it, so the select never quietly reads "Every category" while still
 * filtering.  Rebuilt only when the list changes, so an open select is
 * not torn down under the finger by a store change.
 *
 * `group`, on Recipes, is a second set of picks in the same menu --
 * { label, options, present }, its outfits -- under a heading of its
 * own after the categories, kept by the same rule.  One menu, one
 * pick: `current` is whichever of the two is chosen.
 */
export function fillCategories(select, options, present, current, group = null) {
  const keep = (list, has) => list.filter((o) => has.has(o.value) || o.value === current);
  const shown = keep(options, present);
  const more = group ? keep(group.options, group.present) : [];
  const key = [...shown, ...more].map((o) => o.value).join('\n');
  if (select.dataset.key !== key) {
    select.dataset.key = key;
    const list = (opts) => opts
      .map((o) => `<option value="${esc(o.value)}">${esc(o.label)}</option>`).join('');
    select.innerHTML = `<option value="">Every category</option>${more.length
      ? `<optgroup label="Categories">${list(shown)}</optgroup>
         <optgroup label="${esc(group.label)}">${list(more)}</optgroup>`
      : list(shown)}`;
  }
  select.value = current;
}

/**
 * What an empty tab says when the matches are on the others --
 * "Nothing here -- 8 under Campfire." -- or '' when there are none.
 */
export function elsewhere(tabs, current, counts) {
  const others = tabs.filter((t) => t.id !== current && counts[t.id]);
  return others.length
    ? `Nothing here - ${others.map((t) => `${counts[t.id]} under ${t.title}`).join(', ')}.`
    : '';
}

/**
 * Narrow to a subset, where tapping the pressed chip goes back to
 * everything.  `state[attr]` is the chip's value, or `off` -- 'all'
 * unless the caller says otherwise (a station is null when none is
 * chosen).
 */
export function wireToggles(el, attr, state, onChange, off = 'all') {
  el.addEventListener('click', (event) => {
    const chip = event.target.closest('.chip');
    if (!chip) return;

    state[attr] = state[attr] === chip.dataset[attr] ? off : chip.dataset[attr];
    for (const c of el.children) {
      c.setAttribute('aria-pressed', String(c.dataset[attr] === state[attr]));
    }
    onChange();
  });
}

/**
 * All, and the groups of chips it stands over -- the vendors, then
 * Still needed / Done or Ready / Crafted.  Each group is a radio that
 * can be switched off (wireToggles); All switches off every group.
 * `groups` are { el, attr, off }, `off` being the group's value with
 * nothing chosen.
 *
 * Returns paint(), for the view's update() to call after it has hidden
 * whatever means nothing in the current mode or tab.  It presses each
 * chip from the state, so the groups can never disagree whichever was
 * tapped; presses All while no group on screen narrows anything; and
 * hides All when every group is hidden, as there is nothing for it to
 * stand over.
 */
export function wireFilterChips(allEl, groups, state, onChange) {
  for (const g of groups) wireToggles(g.el, g.attr, state, onChange, g.off);
  allEl.addEventListener('click', (event) => {
    if (!event.target.closest('.chip')) return;
    for (const g of groups) state[g.attr] = g.off;
    onChange();
  });

  return function paint() {
    const shown = groups.filter((g) => !g.el.hidden);
    allEl.hidden = !shown.length;
    allEl.firstElementChild.setAttribute('aria-pressed',
      String(shown.every((g) => state[g.attr] === g.off)));
    for (const g of groups) {
      for (const c of g.el.children) {
        c.setAttribute('aria-pressed', String(c.dataset[g.attr] === state[g.attr]));
      }
    }
  };
}

/**
 * The sort field and its direction.  Choosing a field also sets the
 * direction that field is nearly always wanted in.
 */
export function wireSort(root, id, sorts, state, onChange, name) {
  const remember = () => prefs.set(prefs.sortKey(name), `${state.sort}:${state.dir}`);

  root.querySelector(`#${id}-sort`).addEventListener('change', (event) => {
    state.sort = event.target.value;
    state.dir = sorts[state.sort].start;
    remember();
    onChange();
  });

  root.querySelector(`#${id}-dir`).addEventListener('click', () => {
    state.dir = state.dir === 'asc' ? 'desc' : 'asc';
    remember();
    onChange();
  });
}

/**
 * The rules between the toolbar's groups (app.css) separate a group
 * from the one before it on the same line.  Once the toolbar wraps, a
 * group can start a line of its own, where its rule would only stick
 * out of the margin -- so that group is marked `line-start`, and the
 * rule goes.  CSS cannot see a wrap, hence this.
 *
 * Measured with every rule showing, so a group that only wrapped
 * because of its rule is still called wrapped rather than flickering
 * between the two.  Run again whenever the toolbar changes width, and
 * by the view whenever a group is shown or hidden; the observer lets
 * go once the page is gone.  Returns that re-run.
 */
export function wireRules(bar) {
  const groups = [...bar.querySelectorAll(':scope > .chips, :scope > .sort')];
  const mark = () => {
    for (const g of groups) g.classList.remove('line-start');
    const visible = [...bar.children].filter((el) => !el.hidden && el.offsetParent);
    for (const g of groups) {
      const at = visible.indexOf(g);
      if (at < 0) continue;
      // Back at or left of what came before it: it wrapped.
      const left = g.getBoundingClientRect().left;
      const before = at > 0 ? visible[at - 1].getBoundingClientRect().left : Infinity;
      g.classList.toggle('line-start', left <= before);
    }
  };

  let width = 0;
  const watch = new ResizeObserver(([entry]) => {
    if (!bar.isConnected) return watch.disconnect();
    if (entry.contentRect.width === width) return;
    width = entry.contentRect.width;
    mark();
  });
  watch.observe(bar);
  // The toolbar's faces load late and change every chip's width.
  document.fonts?.ready.then(mark);
  return mark;
}

/**
 * Say what the direction does rather than draw an arrow you have to
 * interpret: "Most first", "Legendary first", "A-Z".
 */
export function paintDir(button, sorts, state) {
  const { ways } = sorts[state.sort];
  button.textContent = `${state.dir === 'asc' ? '↑' : '↓'} ${ways[state.dir]}`;
  button.title = `Sorted ${ways[state.dir].toLowerCase()} - click to reverse`;
}

/** Show more, show less.  `state.shown` is how many are on screen. */
export function wirePager(el, state, update) {
  el.addEventListener('click', (event) => {
    const button = event.target.closest('[data-page]');
    if (!button) return;

    if (button.dataset.page === 'more') {
      state.shown += PAGE;
      update();
    } else {
      state.shown = PAGE;
      update();
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  });
}

/** The comparator for `state`, with the direction folded in. */
export function comparator(sorts, state) {
  const flip = state.dir === 'asc' ? 1 : -1;
  return (a, b) => flip * sorts[state.sort].fn(a, b);
}
