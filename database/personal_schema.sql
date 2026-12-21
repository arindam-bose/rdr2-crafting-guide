-- ============================================================
-- RDR2 Crafting Guide — PERSONAL LAYER
-- ============================================================
-- Lives in the user's browser, never on the server.  js/db.js
-- runs this file in the same sql.js connection as the read-only
-- reference database, so the queries below join across both
-- without an ATTACH.  Only the DDL runs: the queries are
-- comments, the four shapes the layer was designed around.  The
-- live ones, in js/queries.js and js/store.js, read the views
-- below (recipe_state, recipe_stock, ...) rather than joining
-- targets and inventory afresh each time.
-- ============================================================

PRAGMA foreign_keys = ON;

-- ------------------------------------------------------------
-- Append-only history.  Nothing here is ever updated in place:
-- current stock is SUM(delta), an undo is a DELETE, and a
-- mis-entry is fixed with a correcting row.
-- ------------------------------------------------------------
CREATE TABLE ledger (
    id             INTEGER PRIMARY KEY,
    ts             TEXT    NOT NULL DEFAULT (datetime('now')),
    ingredient_id  TEXT    NOT NULL,   -- ingredients.id
    location_id    TEXT    NOT NULL,   -- locations.id
    delta          INTEGER NOT NULL,      -- +gain, -spend
    reason         TEXT    NOT NULL
                   CHECK (reason IN ('kill','loot','buy','craft',
                                     'move','correction')),
    recipe_id      TEXT,                  -- recipes.id, when reason='craft'
    note           TEXT
);

CREATE INDEX idx_ledger_ingredient ON ledger(ingredient_id, location_id);
CREATE INDEX idx_ledger_ts         ON ledger(ts);

-- ------------------------------------------------------------
-- Current stock, derived.  Read this; write to `ledger`.
-- ------------------------------------------------------------
CREATE VIEW inventory AS
    SELECT ingredient_id, location_id, SUM(delta) AS qty
    FROM   ledger
    GROUP BY ingredient_id, location_id
    HAVING SUM(delta) <> 0;

-- ------------------------------------------------------------
-- The same ledger read as a lifetime total rather than a balance.
--
-- Nothing new is recorded for this: a gain is any row with a
-- positive delta, and crafting is the rows the craft transaction
-- below writes, so both numbers were already in the history.
--
-- Unlike `inventory` this keeps rows that have netted to zero --
-- a pelt you gathered and then spent is exactly the case these
-- totals exist to describe.
--
-- A transfer's positive row is kept out of `gathered`: it did not
-- come from a kill, a purchase or the wild, and counting it there
-- would read as loot that a look at the ledger shows was only ever
-- handed over from the Satchel.  `received` is that same total, kept
-- instead of dropped, so a vendor's history still says where its
-- stock actually came from.
--
-- qty <= gathered + received holds by construction: qty is the sum
-- of every delta, the other two only the positive ones, split by
-- reason.
-- ------------------------------------------------------------
CREATE VIEW inventory_totals AS
    SELECT ingredient_id,
           location_id,
           SUM(delta)                                            AS qty,
           SUM(CASE WHEN delta > 0 AND reason <> 'move'
                    THEN delta ELSE 0 END)                       AS gathered,
           SUM(CASE WHEN delta > 0 AND reason = 'move'
                    THEN delta ELSE 0 END)                       AS received,
           -SUM(CASE WHEN reason = 'craft' THEN delta ELSE 0 END) AS used_crafting,
           -SUM(CASE WHEN reason <> 'craft' AND delta < 0
                     THEN delta ELSE 0 END)                      AS given_back
    FROM   ledger
    GROUP BY ingredient_id, location_id;

-- ------------------------------------------------------------
-- What you're working toward.  Absent = 'wanted'.
-- ------------------------------------------------------------
CREATE TABLE targets (
    recipe_id   TEXT PRIMARY KEY,   -- recipes.id
    state       TEXT NOT NULL DEFAULT 'wanted'
                CHECK (state IN ('wanted','done')),
    updated_at  TEXT NOT NULL DEFAULT (datetime('now'))
);

-- ------------------------------------------------------------
-- Every recipe's state, said once.  Read this rather than joining
-- `targets`: a vendor recipe absent from it is 'wanted', and a
-- campfire recipe -- made as often as you like, never ticked off --
-- has no state to track, so it reads 'campfire'.
--
--   vendor  1 for the one-time Pearson, Trapper and Fence recipes,
--           the only ones any count of "crafted" is over
--   done    1 for a vendor recipe crafted, 0 for anything else
-- ------------------------------------------------------------
CREATE VIEW recipe_state AS
    SELECT    r.id                                  AS recipe_id,
              r.repeatable = 0                      AS vendor,
              CASE WHEN r.repeatable THEN 'campfire'
                   ELSE COALESCE(t.state, 'wanted') END AS state,
              r.repeatable = 0
                AND COALESCE(t.state, 'wanted') = 'done' AS done
    FROM      recipes r
    LEFT JOIN targets t ON t.recipe_id = r.id;

-- ------------------------------------------------------------
-- Every ingredient of every recipe, beside what you hold of it
-- where that recipe is made from: the station's own stock, or
-- the Satchel for the Fence and the campfire.  Read this rather
-- than walking recipe -> station -> location -> inventory again.
--
--   have     what is held there, 0 when none
--   covered  1 when that is enough for this recipe alone
--
-- Rows sharing a recipe and a slot are alternatives: any one of
-- them fills the slot.
-- ------------------------------------------------------------
CREATE VIEW recipe_stock AS
    SELECT    ri.recipe_id,
              ri.slot,
              ri.ingredient_id,
              ri.qty,
              st.location_id,
              COALESCE(inv.qty, 0)           AS have,
              COALESCE(inv.qty, 0) >= ri.qty AS covered
    FROM      recipe_ingredients ri
    JOIN      recipes   r   ON r.id  = ri.recipe_id
    JOIN      stations  st  ON st.id = r.station_id
    LEFT JOIN inventory inv ON inv.ingredient_id = ri.ingredient_id
                           AND inv.location_id   = st.location_id;

-- ------------------------------------------------------------
-- Each set's pieces, and how many are crafted: the outfits, the
-- vendors' collections, the camp areas.  Over vendor recipes
-- only, so a set is complete when made = total -- a set with no
-- vendor recipe has nothing to complete, and no row.
-- ------------------------------------------------------------
CREATE VIEW set_progress AS
    SELECT    s.id         AS set_id,
              s.name       AS name,
              s.set_type   AS set_type,
              COUNT(*)     AS total,
              SUM(rs.done) AS made
    FROM      sets s
    JOIN      recipes      r  ON r.set_id     = s.id
    JOIN      recipe_state rs ON rs.recipe_id = r.id AND rs.vendor
    GROUP BY  s.id;

-- ------------------------------------------------------------
-- Every animal some vendor recipe needs, and whether you are done
-- hunting it: nothing left to hunt it for.  Split in two where it
-- has a legendary as well -- the Legendary Wolf is a different hunt
-- from a wolf -- by whether the material is stamped Legendary.
--
--   recipes  the Pearson, Trapper and Fence recipes made from it
--   made     how many of those are crafted
--   done     1 when every one is crafted or covered by what is
--            already held where its vendor draws from (the Fence
--            on the Satchel); made = recipes is "all crafted"
--
-- Stock is pooled per material and place, so two recipes at one
-- vendor cannot both count the same pelt.  No material a vendor
-- wants comes from more than one animal, so none is counted against
-- an animal another could have supplied.
-- ------------------------------------------------------------
CREATE VIEW animal_hunts AS
    WITH uses AS (
        SELECT   a.id, a.name, a.type,
                 COALESCE(i.quality = 'Legendary', 0) AS legendary,
                 rk.ingredient_id, rk.location_id, rk.qty, rk.have,
                 rk.recipe_id, rs.done AS made
        FROM     animals a
        JOIN     ingredient_animals ia ON ia.animal_id = a.id
        JOIN     ingredients        i  ON i.id = ia.ingredient_id
        JOIN     recipe_stock       rk ON rk.ingredient_id = i.id
        JOIN     recipe_state       rs ON rs.recipe_id = rk.recipe_id AND rs.vendor
    ),
    wants AS (
        SELECT   id, legendary,
                 SUM(CASE WHEN made THEN 0 ELSE qty END) <= MAX(have) AS covered
        FROM     uses
        GROUP BY id, legendary, ingredient_id, location_id
    )
    SELECT   u.id                                                  AS animal_id,
             u.name, u.type, u.legendary,
             COUNT(DISTINCT u.recipe_id)                           AS recipes,
             COUNT(DISTINCT CASE WHEN u.made THEN u.recipe_id END) AS made,
             (SELECT MIN(w.covered) FROM wants w
              WHERE  w.id = u.id AND w.legendary = u.legendary)    AS done
    FROM     uses u
    GROUP BY u.id, u.legendary;

-- ------------------------------------------------------------
-- The shortlist: every material each vendor's recipes take, all of
-- them, crafted or not -- what crafting everything there needs --
-- and how much of that is already covered.
--
--   total    what all that vendor's recipes take of it
--   used     what its crafted recipes took
--   have     what is held where that vendor draws from; a balance
--            run below nothing by a correction counts as none
--   covered  used, plus as much of the rest as is held: never
--            more than total, never less than used
--
-- One vendor draws on one place, so stock is pooled per material
-- and vendor, and two recipes cannot both count one pelt.
-- ------------------------------------------------------------
CREATE VIEW vendor_needs AS
    WITH per AS (
        SELECT   r.station_id, rk.ingredient_id,
                 SUM(rk.qty)                                AS total,
                 SUM(CASE WHEN rs.done THEN rk.qty ELSE 0 END) AS used,
                 MAX(MAX(rk.have), 0)                       AS have
        FROM     recipe_stock rk
        JOIN     recipes      r  ON r.id = rk.recipe_id
        JOIN     recipe_state rs ON rs.recipe_id = r.id AND rs.vendor
        GROUP BY r.station_id, rk.ingredient_id
    )
    SELECT   station_id, ingredient_id, total, used, have,
             used + MIN(have, total - used) AS covered
    FROM     per;


-- ============================================================
-- QUERIES
-- ============================================================

-- ------------------------------------------------------------
-- 1. Material card — "Where to go if you have these items".
--    Demand is per STATION, stock is per LOCATION (the Fence
--    draws from the Satchel).
--    Drop the targets join for the general, non-personal mode.
--    Weapon is a subquery, not a join: a material can come from
--    many animals, and joining them would multiply SUM(ri.qty).
-- ------------------------------------------------------------
-- SELECT     ing.name                        AS material,
--            st.name                         AS station,
--            SUM(ri.qty)                     AS needed,
--            COALESCE(inv.qty, 0)            AS have,
--            (SELECT GROUP_CONCAT(DISTINCT w.name)
--             FROM   ingredient_animals ia
--             JOIN   animals a ON a.id = ia.animal_id
--             JOIN   weapons w ON w.id = a.weapon_id
--             WHERE  ia.ingredient_id = ing.id) AS weapon,
--            CASE ing.source_type
--                 WHEN 'animal' THEN 'You need to go hunting!'
--                 ELSE               'You need to go find it!'
--            END                             AS hint
-- FROM       recipe_ingredients ri
-- JOIN       recipes      r   ON r.id  = ri.recipe_id
-- JOIN       stations     st  ON st.id = r.station_id
-- JOIN       ingredients  ing ON ing.id = ri.ingredient_id
-- LEFT JOIN  targets      t   ON t.recipe_id = r.id
-- LEFT JOIN  inventory    inv ON inv.ingredient_id = ing.id
--                            AND inv.location_id   = st.location_id
-- WHERE      COALESCE(t.state, 'wanted') <> 'done'
--   AND      r.repeatable = 0
-- GROUP BY   ing.id, st.id;

-- ------------------------------------------------------------
-- 2. Recipe card — ingredients with the inline marker.
-- ------------------------------------------------------------
-- SELECT     r.name,
--            ri.qty,
--            ing.name,
--            COALESCE(inv.qty, 0)                        AS have,
--            COALESCE(inv.qty, 0) >= ri.qty              AS satisfied
-- FROM       recipes r
-- JOIN       stations           st  ON st.id = r.station_id
-- JOIN       recipe_ingredients ri  ON ri.recipe_id = r.id
-- JOIN       ingredients        ing ON ing.id = ri.ingredient_id
-- LEFT JOIN  inventory          inv ON inv.ingredient_id = ing.id
--                                  AND inv.location_id   = st.location_id
-- WHERE      r.id = :recipe_id;

-- ------------------------------------------------------------
-- 3. What can I craft right now?
--    MIN() over a boolean is 1 only when every ingredient passes.
-- ------------------------------------------------------------
-- SELECT     r.name, st.name AS station
-- FROM       recipes r
-- JOIN       stations           st  ON st.id = r.station_id
-- JOIN       recipe_ingredients ri  ON ri.recipe_id = r.id
-- LEFT JOIN  targets            t   ON t.recipe_id = r.id
-- LEFT JOIN  inventory          inv ON inv.ingredient_id = ri.ingredient_id
--                                  AND inv.location_id   = st.location_id
-- WHERE      COALESCE(t.state, 'wanted') = 'wanted'
-- GROUP BY   r.id
-- HAVING     MIN(COALESCE(inv.qty, 0) >= ri.qty) = 1;

-- ------------------------------------------------------------
-- 4. Crafting, as one transaction: spend the ingredients from
--    the station's stock and mark the recipe done.
-- ------------------------------------------------------------
-- BEGIN;
--   INSERT INTO ledger (ingredient_id, location_id, delta, reason, recipe_id)
--   SELECT ri.ingredient_id, st.location_id, -ri.qty, 'craft', r.id
--   FROM   recipes r
--   JOIN   stations           st ON st.id = r.station_id
--   JOIN   recipe_ingredients ri ON ri.recipe_id = r.id
--   WHERE  r.id = :recipe_id;
--
--   INSERT INTO targets (recipe_id, state) VALUES (:recipe_id, 'done')
--   ON CONFLICT (recipe_id)
--   DO UPDATE SET state = 'done', updated_at = datetime('now');
-- COMMIT;
--
-- Undo:
--   DELETE FROM ledger WHERE recipe_id = :recipe_id AND reason = 'craft';
--   UPDATE targets SET state = 'wanted' WHERE recipe_id = :recipe_id;
