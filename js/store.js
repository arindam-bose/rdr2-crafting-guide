// ============================================================
// The personal layer's durable half.
//
// sql.js is in memory and dies with the tab, so IndexedDB holds
// the ledger and targets as plain rows and replays them on
// startup.  Only the personal tables are stored; the reference
// database is re-fetched (and service-worker cached) instead.
//
// Every write goes to SQLite first, then to IndexedDB, then
// tells the views -- and if IndexedDB refuses it, it is taken back
// out of SQLite too (see mirror()), or it would show now and be
// gone on the next load.  The ledger is append-only, so a write is
// an INSERT and an undo is a DELETE of that one row.
// ============================================================

import * as db from './db.js';
import { craftSpend } from './queries.js';
import * as prefs from './prefs.js';
import { plural } from './render.js';

const IDB_NAME = 'rdr2-personal';
const IDB_VERSION = 1;
const LEDGER = 'ledger';
const TARGETS = 'targets';

// The state Skip left behind, before it was removed.  Still read, so
// an older backup or an older device's rows load: as no mark at all.
const LEGACY_SKIPPED = 'skipped';

const MODE_KEY = 'rdr2:personal-mode';

// ------------------------------------------------------------
// IndexedDB, wrapped just enough to await
// ------------------------------------------------------------

let idbPromise = null;

function idb() {
  return (idbPromise ??= new Promise((resolve, reject) => {
    const req = indexedDB.open(IDB_NAME, IDB_VERSION);
    req.onupgradeneeded = () => {
      const conn = req.result;
      if (!conn.objectStoreNames.contains(LEDGER)) {
        conn.createObjectStore(LEDGER, { keyPath: 'id' });
      }
      if (!conn.objectStoreNames.contains(TARGETS)) {
        conn.createObjectStore(TARGETS, { keyPath: 'recipe_id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  }));
}

function tx(stores, mode, fn) {
  return idb().then((conn) => new Promise((resolve, reject) => {
    const t = conn.transaction(stores, mode);
    let result;
    t.oncomplete = () => resolve(result);
    t.onerror = () => reject(t.error);
    t.onabort = () => reject(t.error);
    result = fn(...stores.map((s) => t.objectStore(s)));
  }));
}

/**
 * Mirror a change already made in SQLite into IndexedDB.  If IndexedDB
 * refuses it -- a full disk, storage taken away mid-visit -- `takeBack`
 * reverses it in SQLite as well and the error is rethrown, so what is
 * on screen never runs ahead of what the next load will find.
 */
async function mirror(stores, write, takeBack) {
  try {
    await tx(stores, 'readwrite', write);
  } catch (err) {
    db.transaction(takeBack);
    throw err;
  }
}

function readAll(store) {
  return idb().then((conn) => new Promise((resolve, reject) => {
    const req = conn.transaction(store, 'readonly').objectStore(store).getAll();
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  }));
}

// ------------------------------------------------------------
// rows into SQLite
//
// A stored row goes back in exactly as it was, id and stamp and all:
// on every load, and whenever a write that IndexedDB refused has to
// be put back the way it was.
// ------------------------------------------------------------

function putLedger(r) {
  db.run(
    `INSERT INTO ledger (id, ts, ingredient_id, location_id, delta, reason,
                         recipe_id, note)
     VALUES (:id, :ts, :ingredient_id, :location_id, :delta, :reason,
             :recipe_id, :note)`,
    {
      id: r.id, ts: r.ts, ingredient_id: r.ingredient_id,
      location_id: r.location_id, delta: r.delta, reason: r.reason,
      recipe_id: r.recipe_id ?? null, note: r.note ?? null,
    });
}

function putTarget(t) {
  db.run(
    `INSERT INTO targets (recipe_id, state, updated_at)
     VALUES (:recipe_id, :state, :updated_at)
     ON CONFLICT (recipe_id)
     DO UPDATE SET state = excluded.state, updated_at = excluded.updated_at`,
    { recipe_id: t.recipe_id, state: t.state, updated_at: t.updated_at });
}

const ledgerRow = (id) => db.one('SELECT * FROM ledger WHERE id = :id', { id });
const dropLedger = (id) => db.run('DELETE FROM ledger WHERE id = :id', { id });
const targetRow = (recipe_id) =>
  db.one('SELECT * FROM targets WHERE recipe_id = :recipe_id', { recipe_id });

// ------------------------------------------------------------
// change notification
// ------------------------------------------------------------

const listeners = new Set();

/** Call `fn` after every write.  Returns an unsubscribe. */
export function subscribe(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

function changed() {
  for (const fn of listeners) fn();
}

// ------------------------------------------------------------
// startup
// ------------------------------------------------------------

/** Replay the stored rows into the open sql.js instance. */
export async function hydrate() {
  const [ledger, stored] = await Promise.all([readAll(LEDGER), readAll(TARGETS)]);

  // Skip is gone (1.0.3).  A recipe someone skipped before then is
  // simply wanted again, which is what no mark at all means, so its
  // row is dropped -- here, and from IndexedDB, so it is gone for good.
  // Not awaited: the rows are already kept out of SQLite, so a failed
  // tidy-up (a full disk) is retried next load rather than stopping
  // this one.
  const targets = stored.filter((t) => t.state !== LEGACY_SKIPPED);
  if (targets.length < stored.length) {
    tx([TARGETS], 'readwrite', (s) => {
      for (const t of stored) if (t.state === LEGACY_SKIPPED) s.delete(t.recipe_id);
    }).catch((err) => console.warn('Could not clear old Skip marks:', err));
  }

  db.transaction(() => {
    for (const r of ledger) putLedger(r);
    for (const t of targets) putTarget(t);
  });

  // Settled once, on the first load that finds no mode stored.  Data
  // with no mode can only be from back when Personalize was the
  // default, so it stays there.  A first visit is written down as
  // General -- otherwise, once it had logged something, the next load
  // would take it for one of those and switch it over unasked.  Old
  // Skip marks count here: they are just as much a sign of someone who
  // was using Personalize.
  if (prefs.get(MODE_KEY) === null) {
    const hasData = ledger.length || stored.some((t) => t.state !== 'wanted');
    prefs.set(MODE_KEY, hasData ? 'personal' : 'general');
  }
}

// ------------------------------------------------------------
// writes
// ------------------------------------------------------------

/**
 * Why a hand-entered change happened, as the ledger records it.  A
 * gain is logged as whatever most likely caused it -- a kill for an
 * animal material, a purchase for ammunition and liquor, loot for
 * anything else -- so the ledger still reads as a history.  Taking
 * one away is nearly always fixing a mis-entry.  Inventory's steppers
 * and a material dialog's buttons both go through this.
 */
const BOUGHT = ['ammo', 'alcohol'];

export function reasonFor(sourceType, delta) {
  if (delta < 0) return 'correction';
  if (sourceType === 'animal') return 'kill';
  return BOUGHT.includes(sourceType) ? 'buy' : 'loot';
}

/**
 * Append one ledger row.  `delta` is signed: positive for a gain,
 * negative for a spend.  Returns the stored row, whose id is what
 * `undo` takes.
 */
export async function record(entry) {
  const [row] = await recordBatch([entry]);
  return row;
}

/**
 * Append a whole batch as one commit: one SQLite transaction and
 * one IndexedDB transaction, however many rows.  Returns the rows,
 * whose ids `undoBatch` takes.
 */
export async function recordBatch(entries) {
  if (!entries.length) return [];

  const rows = db.transaction(() => entries.map(
    ({ ingredient_id, location_id, delta, reason, recipe_id = null, note = null }) => {
      db.run(
        `INSERT INTO ledger (ingredient_id, location_id, delta, reason, recipe_id, note)
         VALUES (:ingredient_id, :location_id, :delta, :reason, :recipe_id, :note)`,
        { ingredient_id, location_id, delta, reason, recipe_id, note });
      return ledgerRow(db.lastInsertId());
    }));

  await mirror([LEDGER], (s) => { for (const r of rows) s.put(r); },
    () => { for (const r of rows) dropLedger(r.id); });
  changed();
  return rows;
}

/** Take a whole commit back. */
export async function undoBatch(ids) {
  if (!ids.length) return;

  const rows = db.transaction(() => {
    const gone = ids.map(ledgerRow).filter(Boolean);
    for (const id of ids) dropLedger(id);
    return gone;
  });
  await mirror([LEDGER], (s) => { for (const id of ids) s.delete(id); },
    () => { for (const r of rows) putLedger(r); });
  changed();
}

/** Remove one ledger row — the undo behind the toast. */
export function undo(id) {
  return undoBatch([id]);
}

// ------------------------------------------------------------
// export / import / reset
// ------------------------------------------------------------

/**
 * Everything personal, as portable JSON.  `device` is the backup's
 * "Firefox on Android" label (see backup.js), there for a person
 * reading the file or the import preview; nothing reads it back.
 * `sorts` is how each list was ordered (see prefs.js), so a restore
 * on another device sets the lists out the same way.  `mode` is
 * Personalize or General, so a restore onto a fresh device -- which
 * starts in General -- opens on the data it just brought back.
 */
export function exportJSON(device = null) {
  return JSON.stringify({
    format: 'rdr2-crafting-guide/personal',
    version: 1,
    exported_at: new Date().toISOString(),
    device,
    reference_build: referenceBuild(),
    mode: isPersonal() ? 'personal' : 'general',
    ledger: db.all('SELECT * FROM ledger ORDER BY id'),
    targets: db.all('SELECT * FROM targets ORDER BY recipe_id'),
    sorts: prefs.sorts(),
  }, null, 2);
}

const MODES = ['personal', 'general'];

/** Which reference database this was recorded against. */
function referenceBuild() {
  return db.one("SELECT value FROM meta WHERE key = 'built_at'")?.value ?? null;
}

const REASONS = ['kill', 'loot', 'buy', 'craft', 'move', 'correction'];
const TARGET_STATES = ['wanted', 'done'];

/**
 * Read an export without touching anything, and say what is in it.
 *
 * Three things are worth catching before the transaction rather than
 * halfway through it: a row missing a column the schema requires, a
 * `reason` its CHECK will refuse, and rows naming materials this
 * build has never heard of.  The
 * ledger stores slugs with no foreign key, so if a name is
 * corrected upstream the slug moves and those rows would import
 * silently and then never appear anywhere.
 */
export function inspectImport(text) {
  let data;
  try {
    data = JSON.parse(text);
  } catch (err) {
    return { fatal: `That is not JSON: ${err.message}` };
  }

  if (data?.format !== 'rdr2-crafting-guide/personal') {
    return { fatal: 'Not a crafting-guide export.' };
  }

  const ledger = Array.isArray(data.ledger) ? data.ledger : [];
  const all = Array.isArray(data.targets) ? data.targets : [];
  // Skips from before Skip was removed are not wrong, just spent:
  // importJSON drops them, so they are counted apart and not checked.
  const targets = all.filter((t) => t?.state !== LEGACY_SKIPPED);
  const skipped = all.length - targets.length;

  const known = (table) =>
    new Set(db.all(`SELECT id FROM ${table}`).map((r) => r.id));
  const ingredients = known('ingredients');
  const recipes = known('recipes');
  const locations = known('locations');

  const problems = [];

  // A row missing a column the schema requires would only fail once
  // the import is under way -- after the stored rows were cleared and
  // the bad ones written in their place, where they would break every
  // load after.  So the shape is checked here, before anything moves.
  const filled = (v) => typeof v === 'string' && v.length > 0;
  const rowsOf = (list) => list.filter((r) => r && typeof r === 'object');
  const malformed =
    ledger.filter((r) => !Number.isInteger(r?.id) || !filled(r.ts) || !filled(r.ingredient_id)
                      || !filled(r.location_id) || !Number.isInteger(r.delta)).length
    + targets.filter((t) => !filled(t?.recipe_id) || !TARGET_STATES.includes(t.state)
                         || !filled(t.updated_at)).length;
  if (malformed) problems.push(plural(malformed, 'row is', 'rows are')
    + ' missing something the database requires');

  const badReason = ledger.filter((r) => !REASONS.includes(r?.reason)).length;
  if (badReason) problems.push(plural(badReason, 'entry has', 'entries have')
    + ' a reason this version does not accept');

  const unknownIngredient =
    new Set(rowsOf(ledger).filter((r) => !ingredients.has(r.ingredient_id))
                  .map((r) => r.ingredient_id));
  if (unknownIngredient.size) {
    problems.push(plural(unknownIngredient.size, 'material is', 'materials are')
      + ' not in this build of the reference data');
  }

  const unknownLocation =
    new Set(rowsOf(ledger).filter((r) => !locations.has(r.location_id))
                  .map((r) => r.location_id));
  if (unknownLocation.size) {
    problems.push(plural(unknownLocation.size, 'location is', 'locations are')
      + ' not in this build');
  }

  const unknownRecipe =
    new Set(rowsOf(targets).filter((t) => !recipes.has(t.recipe_id))
                   .map((t) => t.recipe_id));
  if (unknownRecipe.size) {
    problems.push(plural(unknownRecipe.size, 'recipe is', 'recipes are')
      + ' not in this build');
  }

  if (skipped) {
    problems.push(plural(skipped, 'skipped recipe comes', 'skipped recipes come')
      + ' back as wanted: Skip has been removed');
  }

  // The newest stamp in the file, in the shape SQLite writes them, to set beside latestChange().
  const stamps = [...rowsOf(ledger).map((r) => r.ts), ...rowsOf(targets).map((t) => t.updated_at)]
    .filter(filled);

  return {
    fatal: badReason || malformed ? 'Some entries would be rejected by the database.' : null,
    exported_at: data.exported_at ?? null,
    last_change: stamps.length ? stamps.reduce((a, b) => (b > a ? b : a)) : null,
    device: typeof data.device === 'string' ? data.device : null,
    ledger: ledger.length,
    made: rowsOf(targets).filter((t) => t.state === 'done').length,
    problems,
  };
}

/**
 * Replace everything personal with the contents of an export.
 *
 * Replace, not merge: a ledger id counts up per device, so two
 * devices' rows cannot be told apart and merging would double
 * anything imported twice.  One device is the source of truth.
 */
export async function importJSON(text) {
  const found = inspectImport(text);
  if (found.fatal) throw new Error(found.fatal);

  const data = JSON.parse(text);

  // Clear and refill in one IndexedDB transaction, so a failure part
  // way -- a full disk, a closed tab -- rolls back to the old data
  // rather than leaving nothing.  SQLite follows only once that has
  // landed, rebuilt from what IndexedDB now holds.
  await tx([LEDGER, TARGETS], 'readwrite', (l, t) => {
    l.clear();
    t.clear();
    for (const r of data.ledger ?? []) l.put(r);
    for (const r of data.targets ?? []) if (r.state !== LEGACY_SKIPPED) t.put(r);
  });

  db.transaction(() => {
    db.run('DELETE FROM ledger');
    db.run('DELETE FROM targets');
  });
  await hydrate();

  // Only once the data has landed, so a failed restore keeps the
  // sorts it found.  The open page keeps its own until it is next
  // opened, which from Settings is the next page you go to.
  const sorts = prefs.validSorts(data.sorts);
  if (sorts) prefs.replaceSorts(sorts);

  // The mode the backup was taken in.  A file from before backups
  // carried it goes by what hydrate() decides for a device with no
  // mode stored: Personalize if there is anything in it.
  chosen = MODES.includes(data.mode) ? data.mode
         : isEmpty() ? 'general' : 'personal';
  prefs.set(MODE_KEY, chosen);

  changed();
  return found;
}

/**
 * A count of what is here: the Stats page's scoreboard, and the
 * counts the ledger, import and Settings' erase read from it.
 *
 * Campfire recipes are never crafted or ticked off (see queries.js),
 * so every count below that means "crafted" -- made, spent, the
 * category and vendor breakdowns -- is scoped to the 165 vendor
 * recipes on purpose; a campfire recipe has no such state to count.
 */
export function stats() {
  const one = (sql) => db.one(sql)?.n ?? 0;
  return {
    entries: one('SELECT COUNT(*) AS n FROM ledger'),
    places: one('SELECT COUNT(DISTINCT location_id) AS n FROM inventory WHERE qty > 0'),
    materials: one('SELECT COUNT(DISTINCT ingredient_id) AS n FROM inventory WHERE qty > 0'),
    made: one("SELECT COUNT(*) AS n FROM targets WHERE state = 'done'"),
    vendorRecipes: one('SELECT COUNT(*) AS n FROM recipes WHERE repeatable = 0'),
    spentCents: one(`
      SELECT COALESCE(SUM(r.price_cents), 0) AS n
      FROM   recipes r
      JOIN   targets t ON t.recipe_id = r.id
      WHERE  t.state = 'done' AND r.repeatable = 0`),
    // Denominator and numerator share the same population -- outfit sets
    // with at least one vendor recipe -- so a set with none yet (or only
    // a campfire recipe, which is never marked done) can't sit forever
    // out of reach of 100%.
    outfits: one(`
      SELECT COUNT(DISTINCT s.id) AS n
      FROM   sets s
      JOIN   recipes r ON r.set_id = s.id
      WHERE  s.set_type = 'outfit' AND r.repeatable = 0`),
    outfitsDone: one(`
      SELECT COUNT(*) AS n FROM (
        SELECT   s.id
        FROM     sets s
        JOIN     recipes r ON r.set_id = s.id AND r.repeatable = 0
        LEFT JOIN targets t ON t.recipe_id = r.id
        WHERE    s.set_type = 'outfit'
        GROUP BY s.id
        HAVING   MIN(COALESCE(t.state, 'wanted') = 'done') = 1)`),
    // Each category is sold by one vendor, so the vendor rides along
    // for Stats to group them under.
    byCategory: db.all(`
      SELECT     r.category                                       AS category,
                 st.id                                             AS station_id,
                 st.name                                           AS station,
                 COUNT(*)                                          AS total,
                 SUM(CASE WHEN t.state = 'done' THEN 1 ELSE 0 END) AS made
      FROM       recipes r
      JOIN       stations st ON st.id = r.station_id
      LEFT JOIN  targets t ON t.recipe_id = r.id
      WHERE      r.repeatable = 0 AND r.category IS NOT NULL
      GROUP BY   st.id, r.category
      ORDER BY   r.category`),
    byVendor: db.all(`
      SELECT     st.id                                             AS station_id,
                 st.name                                           AS station,
                 st.color                                          AS color,
                 COUNT(*)                                          AS total,
                 SUM(CASE WHEN t.state = 'done' THEN 1 ELSE 0 END) AS made
      FROM       recipes r
      JOIN       stations st ON st.id = r.station_id
      LEFT JOIN  targets t ON t.recipe_id = r.id
      WHERE      r.repeatable = 0
      GROUP BY   st.id`),
  };
}

/**
 * Every wearable outfit, with how many of its pieces are crafted: the
 * Stats page's Outfits tile.  The same population as stats()' outfit
 * count -- outfit sets, one-time vendor recipes only -- so the rows
 * complete here add up to its "Outfits completed".
 */
export function outfits() {
  return db.all(`
    SELECT   s.id AS id, s.name AS name,
             COUNT(*)                                          AS total,
             SUM(CASE WHEN t.state = 'done' THEN 1 ELSE 0 END) AS made
    FROM     sets s
    JOIN     recipes r ON r.set_id = s.id AND r.repeatable = 0
    LEFT JOIN targets t ON t.recipe_id = r.id
    WHERE    s.set_type = 'outfit'
    GROUP BY s.id
    ORDER BY s.name`);
}

/**
 * The animals Stats lists as done -- apart from stats(), which the
 * ledger, import and erase read just for a count, since this one
 * pools stock for every material a vendor wants.
 */
export function animalsDone() {
  // Every animal some vendor recipe needs, split in two where it has
  // a legendary as well -- the Legendary Wolf is a different hunt from
  // a wolf -- and whether each is done: nothing left to hunt it for.
  // That is every Pearson, Trapper and Fence recipe made from it
  // either crafted or covered by what is already held where its vendor
  // draws from (the Fence on the Satchel), pooled per material and
  // place, so two recipes at one vendor cannot both count the same
  // pelt.  No material a vendor wants comes from more than one animal,
  // so none is counted against an animal another could have supplied.
  return db.all(`
    WITH uses AS (
      SELECT   a.id AS id, a.name AS name, a.type AS type,
               COALESCE(i.quality = 'Legendary', 0)        AS legendary,
               ri.ingredient_id AS ingredient_id, ri.qty AS qty,
               r.id AS recipe_id, st.location_id AS location_id,
               COALESCE(t.state, 'wanted') = 'done'        AS made
      FROM     animals a
      JOIN     ingredient_animals ia ON ia.animal_id = a.id
      JOIN     ingredients i         ON i.id = ia.ingredient_id
      JOIN     recipe_ingredients ri ON ri.ingredient_id = i.id
      JOIN     recipes r             ON r.id = ri.recipe_id AND r.repeatable = 0
      JOIN     stations st           ON st.id = r.station_id
      LEFT JOIN targets t            ON t.recipe_id = r.id
    ),
    wants AS (
      SELECT   u.id, u.legendary,
               SUM(CASE WHEN u.made THEN 0 ELSE u.qty END) <= COALESCE(MAX(inv.qty), 0) AS covered
      FROM     uses u
      LEFT JOIN inventory inv ON inv.ingredient_id = u.ingredient_id
                             AND inv.location_id   = u.location_id
      GROUP BY u.id, u.legendary, u.ingredient_id, u.location_id
    )
    SELECT   u.id, u.name, u.type, u.legendary,
             COUNT(DISTINCT u.recipe_id)                          AS recipes,
             COUNT(DISTINCT CASE WHEN u.made THEN u.recipe_id END) AS made,
             (SELECT MIN(w.covered) FROM wants w
              WHERE  w.id = u.id AND w.legendary = u.legendary)   AS done
    FROM     uses u
    GROUP BY u.id, u.legendary
    ORDER BY u.name`);
}

/**
 * What has been written since `since` (a moment as an ISO string, or
 * null for "ever"): how many ledger rows and recipe marks are newer,
 * and the oldest of them.  Undoing a logged entry deletes its row, so
 * that comes off the count; undoing a craft rewrites the recipe's
 * mark instead, so that still counts as one change -- erring
 * towards a backup, never away from one.
 *
 * SQLite stamps rows with datetime('now') -- UTC, "YYYY-MM-DD HH:MM:SS"
 * -- so the ISO string is cut to that same shape and the two compare
 * as text.  That makes a row written in the same second as the backup
 * count as part of it: a second is shorter than any two taps.
 */
export function changesSince(since) {
  const stamp = since ? since.slice(0, 19).replace('T', ' ') : '';
  const row = db.one(`
    SELECT COUNT(*) AS n, MIN(at) AS oldest FROM (
      SELECT ts         AS at FROM ledger  WHERE ts         > :stamp
      UNION ALL
      SELECT updated_at AS at FROM targets WHERE updated_at > :stamp)`,
    { stamp });
  return {
    count: row?.n ?? 0,
    oldest: row?.oldest ? new Date(`${row.oldest.replace(' ', 'T')}Z`) : null,
  };
}

/**
 * When anything here last changed -- the newest ledger row or recipe mark -- as SQLite stamps
 * it ("YYYY-MM-DD HH:MM:SS", UTC), or null with nothing at all.  Bring it back sets it beside
 * the same stamp read from a file.
 */
export function latestChange() {
  return db.one(`
    SELECT MAX(at) AS at FROM (
      SELECT MAX(ts) AS at FROM ledger
      UNION ALL
      SELECT MAX(updated_at) AS at FROM targets)`)?.at ?? null;
}

/**
 * True when there is nothing personal here at all -- nothing to lose.
 * A recipe marked 'wanted' is what every recipe is with no mark at all
 * (a craft put back leaves one behind), so it does not count.
 */
export function isEmpty() {
  return !db.one('SELECT 1 AS n FROM ledger LIMIT 1')
      && !db.one("SELECT 1 AS n FROM targets WHERE state <> 'wanted' LIMIT 1");
}

/** Throw the personal layer away. */
export async function reset() {
  const { ledger, targets } = db.transaction(() => {
    const kept = { ledger: db.all('SELECT * FROM ledger'),
                   targets: db.all('SELECT * FROM targets') };
    db.run('DELETE FROM ledger');
    db.run('DELETE FROM targets');
    return kept;
  });
  await mirror([LEDGER, TARGETS], (l, t) => { l.clear(); t.clear(); }, () => {
    for (const r of ledger) putLedger(r);
    for (const t of targets) putTarget(t);
  });
  changed();
}

// ------------------------------------------------------------
// personal vs general mode
//
// The two Notion versions, collapsed into one app: general shows
// the reference data alone, personal folds in what you have.
// ------------------------------------------------------------

// General until someone chooses otherwise.  A first visit has nothing
// logged, and Personalize with nothing logged is every card saying
// "go hunting" -- General is useful from the first second.  Someone
// who logged things back when Personalize was the default never had
// to choose it; hydrate() settles them on it, so nobody is moved.
//
// The choice is held here as well as stored, so it still takes for the
// rest of the visit in a browser that will not keep it -- blocked site
// data, some private modes -- where a write fails without a word.
let chosen = null;

export function isPersonal() {
  return (chosen ?? prefs.get(MODE_KEY)) === 'personal';
}

export function setPersonal(on) {
  chosen = on ? 'personal' : 'general';
  prefs.set(MODE_KEY, chosen);
  changed();
}

// ------------------------------------------------------------
// crafting — query 4, with persistence
//
// Spending and marking done is one SQLite transaction, mirrored
// to IndexedDB in one IndexedDB transaction.  Undo deletes the
// same rows: that is the whole point of an append-only ledger.
// ------------------------------------------------------------

/** Spend a recipe's ingredients from its station's stock, and mark it done. */
export async function craft(recipe_id) {
  const spend = craftSpend(recipe_id);
  if (!spend.length) throw new Error(`Nothing to spend for ${recipe_id}.`);

  const { rows, target, before } = db.transaction(() => {
    const was = targetRow(recipe_id);
    const ids = [];
    for (const s of spend) {
      db.run(
        `INSERT INTO ledger (ingredient_id, location_id, delta, reason, recipe_id)
         VALUES (:ingredient_id, :location_id, :delta, 'craft', :recipe_id)`,
        { ...s, recipe_id });
      ids.push(db.lastInsertId());
    }
    db.run(
      `INSERT INTO targets (recipe_id, state) VALUES (:recipe_id, 'done')
       ON CONFLICT (recipe_id)
       DO UPDATE SET state = 'done', updated_at = datetime('now')`,
      { recipe_id });

    return { rows: ids.map(ledgerRow), target: targetRow(recipe_id), before: was };
  });

  await mirror([LEDGER, TARGETS], (l, t) => {
    for (const r of rows) l.put(r);
    t.put(target);
  }, () => {
    for (const r of rows) dropLedger(r.id);
    if (before) putTarget(before);
    else db.run('DELETE FROM targets WHERE recipe_id = :recipe_id', { recipe_id });
  });
  changed();
  return rows;
}

/** Put a crafted recipe back: refund the spend, mark it wanted again. */
export async function uncraft(recipe_id) {
  const { rows, target, before } = db.transaction(() => {
    const spent = db.all(
      `SELECT * FROM ledger WHERE recipe_id = :recipe_id AND reason = 'craft'`,
      { recipe_id });
    const was = targetRow(recipe_id);

    db.run(`DELETE FROM ledger WHERE recipe_id = :recipe_id AND reason = 'craft'`,
           { recipe_id });
    db.run(`UPDATE targets SET state = 'wanted', updated_at = datetime('now')
            WHERE recipe_id = :recipe_id`, { recipe_id });

    return { rows: spent, target: targetRow(recipe_id), before: was };
  });

  await mirror([LEDGER, TARGETS], (l, t) => {
    for (const r of rows) l.delete(r.id);
    if (target) t.put(target);
  }, () => {
    for (const r of rows) putLedger(r);
    if (before) putTarget(before);
  });
  changed();
}
