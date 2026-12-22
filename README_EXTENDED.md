# RDR2 Crafting Guide: extended README

How the guide is built, and why it is built that way: the privacy policy, the
data layers, the build scripts, hosting, the look, and every screen in detail.
For what the guide is and how to use it, start with the [README](README.md).

A static site with no build step: plain ES modules, [sql.js] in the browser, and
a service worker so it keeps working out of signal range. Nothing you log is
uploaded — the reference data is a read-only SQLite file that ships with the app, and your
own inventory lives in your browser.

[sql.js]: https://sql.js.org

## Privacy, enforced

"Nothing you log is uploaded" is not a promise the reader has to take on trust: the
page tells the browser to refuse anything else. Every page carries a
Content-Security-Policy as a `<meta>` tag -- GitHub Pages cannot set headers --
first in `<head>`, so it covers everything after it:

- `default-src 'self'`: the page may load and fetch from its own origin and
  nowhere else. A request to any other server is blocked by the browser and
  shows in its console.
- The one exception is Google Analytics, which counts page visits:
  `script-src` adds `https://www.googletagmanager.com` for `gtag.js`, and
  `connect-src` and `img-src` add Google's analytics domains for the hits it
  sends. It sees which pages are opened, never the inventory, which stays in
  IndexedDB. See Analytics and consent, below.
- `script-src` adds `'wasm-unsafe-eval'`, which lets sql.js compile its
  WebAssembly and nothing more -- JavaScript `eval` stays blocked -- and the
  SHA-256 hash of the one inline script, the theme line in `<head>`. Change a
  byte of that script and it stops running: recompute the hash (sha256 of the
  text between the tags, base64), update the policy, and rerun
  `scripts/build_pages.py`, which copies both into every search page. The other early
  scripts are files (`js/mode-toggle-early.js`, `js/file-protocol.js`) so they
  need no hash.
- `style-src` allows inline styles, for the progress bars' `style="width:…"`.
  A style can still only load from this origin.
- `object-src`, `base-uri` and `form-action` are all `'none'`.

`<meta name="referrer" content="no-referrer">` keeps the page's address out of
the `Referer` header when a link leads off the site. Those links -- the wiki
pages, the acknowledgements, the source code and issues, Buy me a coffee -- are plain
anchors that open in a new tab; apart from Google Analytics nothing from
another site is embedded, so nothing else is contacted until one is
followed. `frame-ancestors` cannot be set from a meta tag, so it is not.

## Analytics and consent

Nothing of Google's loads until the visitor agrees. `js/analytics.js`, on
every page and loaded with `defer` so it never holds up the first paint, asks
everyone with a banner at the foot of the page: *May we count your visit?*
Accept loads `gtag.js` and counts the visit; Decline loads nothing. The answer
is kept in localStorage (`rdr2:analytics-consent`, `granted` or `denied`) and
held in memory for the visit where storage is blocked.

**Cookie settings** brings the banner back to change the answer: a row in
Settings' About tile that shows the current one. No footer carries it, the
app's or the static browse pages', to keep them short; visitors on the browse
pages change it from the guide's Settings. The row is just a button carrying
`data-consent-open`, which the script answers with a delegated listener.
Declining after accepting sets `ga-disable-<id>` for the rest of the visit and
deletes the `_ga` cookies on every parent domain of the host. The script fires
`rdr2:consent` on `window` when the answer changes, which is how Settings
repaints its row.

It is a file rather than Google's usual inline snippet, so the policy needs no
second hash.

## Two layers

**Reference** — `data/rdr2.db`, built from the crafting workbook by
`scripts/build_db.py`. Recipes, ingredients, the
animals or plants each one comes from, the weapon that leaves each pelt unspoiled, and
which station crafts what. Read-only, rebuilt from source rather than edited.

Recipes come in two kinds. A **one-time** recipe is made once at Pearson, the
Trapper or the Fence, and is tracked: crafted or still wanted. A
**repeatable** one (`recipes.repeatable = 1`) is made at your own campfire as
often as you have the ingredients; it is shown, never crafted or ticked off,
and its `price_cents` is what the recipe itself costs to buy. A repeatable
recipe may take alternatives -- Currant or Prairie Poppy -- which
`recipe_ingredients` records as rows sharing a `slot`.

Some plants the satchel files under a general name: Desert, Hummingbird and
Red Sage all go in as **Sage**, Blackcurrant and Golden Currant as **Currant**,
Alaskan and American Ginseng as **Ginseng**. The ingredient is the general
name, and `ingredient_plants` says which `plants` it is picked from, the way
`ingredient_animals` does for a meat. Oleander Sage is kept apart: it is the
poisonous one, and only the poison recipes take it.

Each plant has a `type` (Berry, Flower, Herb, Mushroom, Root, Other), which
the search pages group Plants by; the plants behind one ingredient must agree,
and the build warns if they do not. A recipe may carry a `link` to its wiki
page (the saddles, talismans and trinkets do), shown on its Type.

**Personal** — `database/personal_schema.sql`, created at runtime in the same
sql.js connection so the two can be joined without an `ATTACH`. It is an
append-only `ledger`: current stock is `SUM(delta)`, an undo is a `DELETE`, and
a mis-entry is fixed with a correcting row. IndexedDB holds those rows between
visits and replays them on startup. Every write lands in SQLite first and then
IndexedDB; if IndexedDB refuses it, the write is taken back out of SQLite too,
so the page never shows a change the next load would not find.

Demand is per **station**, stock is per **location** — the Fence sells from its
own counter but draws on your Satchel.

What is derived from the two is said once, as views beside the tables, and the
queries read those rather than working it out again each time. Views store
nothing, so a backup is still just the ledger and the targets:

- `inventory` — the current stock, per material and location; `inventory_totals`
  the same ledger as lifetime totals (gathered, received, used crafting).
- `recipe_state` — every recipe's state: `wanted` or `done` for a vendor recipe
  (absent from `targets` means wanted), `campfire` for one made at your fire,
  which has no state; with `vendor` and `done` flags, since every count of
  "crafted" is over the 165 vendor recipes alone.
- `recipe_stock` — every ingredient of every recipe beside what is held where
  that recipe draws from (`have`) and whether that is enough (`covered`): the
  recipe to station to location to stock walk, done once.
- `set_progress` — each set (outfit, vendor collection, camp area) with its
  vendor pieces, `total` and `made`; complete when the two are equal. Stats'
  outfit counts and its Outfits tile read it.
- `animal_hunts` — every animal a vendor recipe needs, a legendary apart from
  the plain animal, with its `recipes`, how many are `made`, and `done`: each
  either crafted or covered by stock where its vendor draws from. Stats' Animals
  done and its legendary count read it.
- `vendor_needs` — every material each vendor's recipes take, crafted or not,
  with its `total`, what crafted recipes `used`, what is held (`have`) and how
  much is `covered`: used plus as much of the rest as is held. Stats' Materials
  needed reads it.

## Running it

Any static server, from the repository root:

    python3 -m http.server 8000

then open <http://localhost:8000>. It needs to be served over HTTP rather than
opened as a file, because the modules and the database are fetched. The
security policy is in the page itself, so a local server enforces it exactly as
the live site does.

## Rebuilding the database

    pip install pandas openpyxl
    python3 scripts/build_db.py --check-ids data/rdr2.db

Its one source is `data/raw/rdr2_crafting.xlsx`, which is the database a sheet
to a table: each sheet has a table's name and its columns, and every row goes in
as it stands, ids included. Pass another path to build from a different
workbook. Four sheets are not tables of their own: `ammo`, `alcohols` and
`collectables` hold the wiki `link` for the ingredients of those kinds, and
`special_ingredient_links` (`ingredient_id`, `link`) that of an animal material
from several animals, which has no one animal's page to link through. All four
fill `ingredients.link`.

Corrections go in the workbook, never in `rdr2.db` — every build replaces the
database, so an edit made there is lost on the next one.

Ids are prefixed slugs (`ing-perfect-beaver-pelt`), and they are the
workbook's to keep: the personal layer stores those strings, so an id stays put
when its row's name is corrected — `animal-bear` is the Grizzly Bear, and
`recipe-explosive-slug` the Explosive Shotgun Slug. A new row's id is its name,
slugged. `--check-ids` names the build being replaced: every ingredient, recipe
and location id in it must survive, and the build fails if one is gone.

Anything the database would refuse is an error, reported with its sheet and
row, and fails the build, leaving the old database as it was: a blank id, an id
used twice, an id without its table's prefix, a reference to a row that is not
there, a value outside a `CHECK`, a count that is not a whole number. What it
would take but is probably a slip is a warning, and the build goes ahead: a sheet
or column the database has no place for, a `warmth_rank`
the description does not bear out, a fish with no bait or another animal with
no weapon, a plant picked for nothing, a slot whose alternatives ask for
different quantities.

The build stamps a `meta` table with the date and schema version, which every
export records.

After a rebuild, or any change to the images or fonts, bump the release in
`js/version.js` — its `number` names the offline cache in `sw.js`, the masthead
shows it beside the name (on the search pages too), and Settings shows it with
its `date` as the tool version. Versions run x.0.y: x is the GitHub release (tagged `vX.0.0`), y the
build within it, bumped with every change that ships and started again at 1
when x moves on (1.0.7, then 2.0.1). Skipping the bump after a rebuild is not
harmless: a returning visitor would get the new code with the old cached
database. The database, the wasm runtime,
the fonts and the artwork (every icon in both colourways, listed in `sw.js`)
are cached hard — they are big and only ever replaced
wholesale — while app code is served network-first, so edits show up on reload
without a bump.

A new release's cache is filled with `cache: 'reload'`, past the browser's own
HTTP cache, and a cache-first file is only ever answered from this release's
cache. Both were learned the hard way: 1.0.1 shipped the plants tables, and
returning visitors opened the guide to an error. Their new cache had been filled
from GitHub Pages' ten-minute HTTP cache, which still held the old database, and
once cached it was served for good. Only clearing the site's data cleared it.
1.0.2 fixed the service worker, and `js/notice.js` tells each returning visitor
once what to do if a page still errors: reload, or back up, clear the site's
data, and restore. It is only shown to someone who had been here before, read
from storage before this visit writes to it. It has run its course, and its
`ACTIVE` is now `false`; set it back to `true` for a future notice of the same
kind.

## Search pages

The app lives behind a `#` in the address and builds every card in the
browser, which a search engine sees as one empty page. So every material and
every recipe also gets a plain HTML page of its own, written from `rdr2.db`:

    python3 scripts/build_pages.py            # after every rebuild of rdr2.db
    python3 scripts/build_pages.py --check    # exit 1 if any page is stale

That writes `materials/<slug>/` and `recipes/<slug>/` — the slug is the id
without its prefix, so `ing-perfect-beaver-pelt` is
`materials/perfect-beaver-pelt/` — the A–Z lists `materials/` and `recipes/`,
and `sitemap.xml`. Like the database, they are generated and committed; never
edit one by hand. Each carries the facts the app's dialog does, in the app's
own stylesheet, and an "Open in the crafting guide" link to the same card in
the app (`#/materials/<id>`). Their only scripts are `js/version.js`, for the
number beside the name, `js/analytics.js`, with its cookie banner, and the
theme line, which the generator
copies out of `index.html` along with the Content-Security-Policy that allows
it by hash, so the two never drift apart. Every link in them is
relative; the one absolute address, for canonical links and the sitemap, is
`SITE_URL` at the top of the script.

A material's or recipe's page keeps a reading width. The two A–Z lists take
the app's full width instead. Each is split into groups -- Animal Materials,
Plants and Misc. Items; Pearson, the Trapper, the Fence and the Campfire --
under a large heading, with a rule between groups. Inside a group the names
run in one newspaper flow of columns, as many as fit, each as wide as the
longest name so every name stays on one line, with each category (an animal
material's part, a plant's type, a supply's kind, a recipe's category) as a
small heading over its names. The heading rides in its first name's list item,
so it can never be stranded at the foot of a column. Only on a phone does the
longest recipe wrap.

The service worker leaves these pages out of the offline cache. Offline, one
that was never loaded redirects to its card in the app instead.

## Hosting

The site is this repository's own GitHub Pages site, built from `main` at the
root. Pages serves every project site of the account under the user site's
custom domain, so it lives at <https://arindambose.com/rdr2-crafting-guide/>,
beside the personal site from `arindam-bose/arindam-bose.github.io`. A push to
`main` is a deploy. Three things follow from sharing that domain:

- Search engines read `robots.txt` only at the root of a domain, so the
  sitemap is announced from the user-site repository's own `robots.txt`
  (`Sitemap: https://arindambose.com/rdr2-crafting-guide/sitemap.xml`)
  and submitted in Google Search Console under a property for
  `https://arindambose.com/`.
- GitHub Pages uses one `404.html`, at the root of the user-site repository,
  for every missing address on the domain -- this site cannot have its own.
- Every site on the domain shares one browser origin, so one localStorage, one
  IndexedDB and one cache storage. Everything this one keeps is named for it
  -- `rdr2:` keys, the `rdr2-personal` database, `rdr2-crafting-v*` caches --
  and its service worker deletes only its own old caches, never another's.
  Another tool on this domain needs the same care.

The canonical address is `SITE_URL` in `scripts/build_pages.py`; change it
there and rerun the script, then `index.html`'s canonical and `og:` tags by
hand.

## Layout

    index.html            shell: masthead, tabs, toast, footer
    materials/, recipes/  the search pages, generated (see Search pages)
    sitemap.xml           every one of them, generated
    app.css               one layout for phone and desktop, and the theme
    data/rdr2.db          reference data, read-only, built from data/raw/
    data/raw/             its source, the crafting workbook
    scripts/build_db.py   the build
    scripts/build_pages.py  the search pages, from the build
    fonts/
      marston/            Marston, the display face, with its licence
      fb_remington/       FB Remington, the body face
      rdr2_lino_regular/  RDR Lino Regular, the heading face
    images/               the logo and the favicons cut from it, the cover
                          art, and the station, tab, quality and coffee
                          icons, each in a parchment and a leather
                          colourway; images/icons/_source/ (not committed)
                          holds them at full size, to cut them again
    database/
      personal_schema.sql the personal layer's tables and views, and the four queries
    js/
      db.js               open sql.js, create the personal tables
      store.js            ledger writes, IndexedDB, export/import, crafting
      queries.js          every read, as functions
      render.js           card and material-detail templates, and the
                          pieces they share (quality stars, station icons)
      dialog.js           the detail dialog every card opens: close
                          button, Esc, backdrop, repaint on a store change
      nav.js              the address: which page, and which card is open
      history-nav.js      Back and Forward for the installed app, on every
                          page; a plain script, not a module
      prefs.js            localStorage, guarded: theme, location, sorts, last export;
                          and sessionStorage for the session's filters
      views/materials.js  "Where to go if you have these items"
      views/material-dialog.js
                          a material, opened -- the one dialog Materials
                          and Inventory both open
      views/inventory.js  entry: pick a location, search, tap +/-, and
                          the Transfer panel
      views/recipes.js    the catalogue, and the recipe dialog you craft in
      views/settings.js   backup and restore, reset, About with
                          the home-screen install, the Support tile, and the
                          links to the other two tools
      views/ledger.js     the history, as a dialog opened from Stats
      views/stats.js      Stats, a page under More: your scoreboard in
                          Personalize, the switch to it in General
      views/guide.js      About and How to use, as dialogs from Settings
      views/toolbar.js    search, filters, chips, sort, the rules between
                          them and the pager, shared by Materials, Recipes
                          and Inventory
      help.js             the round ? whose tip shows on hover, focus or
                          tap, in place of a note left on the page
      toast.js            the undo toast, which follows an open dialog; its x
                          sits behind a rule, well clear of Undo
      theme.js            parchment or leather, remembered per device
      main.js             boot and hash routing
      more-menu.js        the tab bar's More menu (Stats, Settings): shut on
                          a tap outside, Esc, or a page picked; classic, so
                          the static pages load it too
      backup.js           backups: download, restore, and when one is due
      import.js           bringing a backup back from anywhere: the masthead's
                          Import, a dropped file, Settings, Inventory; the
                          Replace your data? dialog and the drop overlay
      device.js           which browser on which system, for backups' names
                          and the install steps
      install.js          the browser's install prompt, kept for Settings
      version.js          the release number and date, read by sw.js too;
                          on a page it fills in the masthead's version
      notice.js           a one-time notice to returning visitors after an
                          update (switched off with ACTIVE = false)
      mode-toggle-early.js
                          sets the mode switch before main.js has loaded
      file-protocol.js    explains why the page will not run from file://
    vendor/               sql.js, vendored so nothing is fetched from a CDN
    sw.js                 offline cache

## Look

### The colours

The palette is the five colours of the game's key art —
[#bd081a, #feac01, #b90303, #020002, #fffeff][palette] — declared verbatim at
the top of `app.css` as `--rdr-*`. Everything either theme paints is derived
from them.

There are two themes off that one palette. **Parchment** is the default: the
palette's white aged into paper, its black used as ink. **Leather** is the same
five colours after dark — that black warmed towards hide, that white warmed
towards parchment. Neither theme uses the raw pair, because pure `#020002`
under pure `#fffeff` is a glare to read a long list on.

Only the tokens at the top of `app.css` change between them. Nothing further
down the file knows which theme is on, which is the point of the split.

Then two signals, kept apart in both themes: **amber** is the one colour that
asks for a press — buttons, the lit tab, anything staged — and **red** only
ever means trouble, a material you are short of or data about to be thrown
away.

The line that keeps this working is that **red and amber are never decoration**.
Everything else warm on the page — `--ink-name` for the name of a material or a
recipe, `--ink-label` for the USED IN / LOCATIONS / INGREDIENTS captions, the
station stripes and icons, the hover edge — is chrome, and chrome never carries
status. A
name is a name whether or not you own the thing. Spend red on a heading and the
red count on a vendor's demand row below it stops meaning *you are short of
this*.

Each signal is two tokens, because a colour that fills a shape and a colour
that draws a word are not the same colour:

| | fills | draws |
|---|---|---|
| parchment | `--accent` `#feac01` | `--accent-text` `#8a5600` |
| leather | `--accent` `#feac01` | `--accent-text` `#feac01` |
| parchment | `--danger` `#bd081a` | `--danger-text` `#b90303` |
| leather | `--danger` `#bd081a` | `--danger-text` `#ec6a5a` |

Amber on paper is 1.4:1 and unreadable, so parchment draws with an ochre and
keeps the amber for button fills, where near-black sits on it at 8.9:1. The red
runs the other way: the raw palette red reads fine on paper and is 2.9:1 on
leather, so only leather needs a lit variant. Every colour that sets text
clears 4.5:1 against the surface it sits on, in both themes.

The station stripes are the one place colour is asked to identify rather than
to signal, and three warm hues at 3px are harder to tell apart than the blue,
yellow and pink they replaced. They are picked to separate in lightness as well
as hue — no two are closer than 1.26:1 — and, more to the point, the station is
always named in words beside its stripe. The colour reinforces the label; it is
never the only thing carrying it. Each station also has its own icon — a
stamped medallion, drawn in two colourways so its disc always matches the
text beside it — which stands in for the station's name after a recipe card's
title, and leads it on a demand row and in a dialog. Quality is drawn the
game's way, as a stamp of stars: grey for Perfect, gold for Legendary.
The Campfire takes a fourth, a muted sage, kept clear of the green of a tick so
that "made at your own fire" never reads as "you have enough".

The theme is a preference rather than data, so it lives in `localStorage` and
is per device — the same person reads this on a bright phone outdoors and a
dark screen at night. `index.html` applies it inline before the first paint,
after the stylesheet has loaded, so the choice never flashes and the script can
read the theme's own `--bg` back out of the CSS instead of keeping a second
copy of it. It is the one inline script, allowed by its hash — see Privacy,
enforced, before editing it.

### The lettering

Three faces, in three tiers. [Marston] by Neale Davidson is the loudest and the
rarest: the site's own name, a page's title and the tab bar. [RDR Lino Regular]
sets everything that reads as a header or a control rather than prose — a
card's name, a dialog's title, a section's caption, the switches, every
button's label and the version beside the site's name. Both are caps-only display faces, so neither ever sets prose.
[FB Remington] by Fred Brutus sets everything else, which on these screens is
mostly numbers: `3/3`, `2x Oregano`, `$14.95`. It is monospaced, so those
columns line up on their own. All three are free, and all are vendored under
`fonts/`.

FB Remington ships one weight and no italic, so the browser synthesises both.
That is the right trade here rather than a compromise: a real Remington had one
weight too, and emphasis was struck twice over the same spot.

Its character set is a typewriter's, which is to say 152 codepoints. It has no
`×`, `✓`, `·`, `−`, `—` or `•`. A browser fills a gap like that from the next
font in the stack, which puts a second typeface inside `2× Oregano` at a
different width and weight — so nothing here asks for one. The app types what
the machine could type:

| was | is | where |
|---|---|---|
| `·` | `-` | separators: `Pearson - Sep 22, 12:49 AM` in the ledger |
| `×` | `x` | quantities: `2x Oregano` |
| `−` | `-` | the stepper, a negative delta |
| `—` | `--` | prose |

That costs nothing — the one `·` left is in `document.title`, which the browser
draws in its own font — and the page reads as one face throughout.

Made and open take the same checked or unchecked box the card's own corner
mark stamps — a small image, swapped by theme, not a character the font would
have to have — so a have/short ingredient or a used-in recipe never depends on
a glyph FB Remington lacks. Retired and plain have no such icon and stay as
type, each alone in a `.mark` span, `aria-hidden`: `–` for retired, `·` outside
personal mode, with the colour beside it already carrying the meaning where
one still applies. A gap there is contained in a way a gap mid-word is not, so
`.mark` gets its own stack rather than whatever the browser would otherwise
fall back to. The `×` on a dialog's close button is the same kind of thing, an
icon with an `aria-label`, and takes the same stack.

The last `•` was not the app's to type: seven saddles carried their five stat
lines as a Notion bulleted list, bullet characters and all, inside a single
`description`. That was a list pretending to be a paragraph. The markers are
gone and each item is a line of its own, and the Recipes card renders a
multi-line description as a real `<ul>` whose marker is a CSS hyphen. The recipe
dialog goes one step further and splits each line at its colon, so the stat and
its value sit in two columns: `Stamina Drain Rate … -50%`. The
reference data is ASCII throughout.

The rule that assigns the two faces is the last thing in `app.css` on purpose:
every control in the file sets `font: inherit` to match the page rather than
the operating system, and that shorthand resets the family, so anything
assigned earlier loses.

[palette]: https://www.color-hex.com/color-palette/72703
[Marston]: https://www.pixelsagas.com/
[RDR Lino Regular]: http://www.onlinewebfonts.com
[FB Remington]: https://www.dafont.com/fb-remington.font

## State

All four screens work end to end.

### General and Personalize

A first visit opens in **General**: the reference data whole, useful before
anything is logged, rather than every card saying *You need to go hunting!*
over an empty ledger. **Personalize** folds in what you have. The first load
that finds no mode stored writes one down — General for a new visitor;
Personalize for a device that already holds data from before General was the
default, so nobody is switched over unasked. The choice is also held in memory,
so it still takes for the visit where storage is blocked.

General hides every personal control on Materials and Recipes, and leaves
Inventory read-only: the counts show, but the steppers and Transfer buttons
are disabled, and a Transfer panel left open closes. Changes staged in
Personalize are held for its return, but General shows only saved counts and
puts the save bar away, and staging and saving both refuse there. Above the
list, and above search results, sits why — *Logging is for Personalize* —
with a button that turns it on, shown for as long as the page is in General. Turning it on shows the one-time note on where
the data lives, the first moment it applies.

The masthead switch shows both words on a wide screen. From 630px down it
shows only the one in force, small above the track, and Import and Back up
beside it take the same shape — each word small above its upload or download
medallion — with a rule between them and the switch. Wider, Import and Back up
are filled buttons in the shade of Settings' Download. The switch's tooltip names the mode it is in, then what a
tap does.

### The page around it

The cover art is shown full height on every page. The footer sits at the foot of the window however little a page holds.

On anything but a phone -- the wide layout, 720px and up, at least 500px tall --
the search box, filters, sort and tabs of Materials, Recipes and Inventory (each
page's `.view-head`) stay pinned under the masthead as the list scrolls, so they
are in reach at the foot of a long list. The page title scrolls away with the
cover. The band wears the body's own fixed background, takes a shadow only once
it has stuck, and `main.js` measures the masthead and the band so it pins in the
right place and keyboard focus scrolls clear of it. A phone keeps the plain
scrolling page, where the band would crowd out the list; the height guard
covers a phone turned sideways. Inventory's Transfer panel treats the band's
foot as the top of the screen: it closes once its button slides under the band.
With no room below its row it may still open upwards over the band, rather than
over the row it is about.

The page is not `viewport-fit=cover`, and asks for `env(safe-area-inset-bottom)`
on iOS alone. Firefox for Android reports the system navigation bar as a bottom
inset until the first scroll, so a fixed tab bar padded by it grew a blank band
of that height under it. On an iPhone, though, the screen's rounded corners
clipped the outer two tabs and the home indicator sat over their names. So
under `@supports (-webkit-touch-callout: none)` -- a test only WebKit on iOS
passes -- the tab bar takes the inset, or 16px if that is more, as
`--tabs-inset`. Everything docked above the bar (the save bar, the toast, the
cookie question, the Transfer sheet) adds the same.

iOS zooms the page in on any field set smaller than 16px when it takes focus,
and leaves it zoomed. So on iOS, by the same test, the search box, the
dropdowns and the restore paste box are 16px. Not `maximum-scale=1`, which
would take pinch zoom away on Android too.

Opened from the home screen the guide has no browser toolbar, so no Back.
`js/history-nav.js` draws its own: a Back and Forward pill at the left above the
tabs, on the app and the search pages alike, shown only when installed. It
steps through the browser's own history. To grey out a button with nowhere to
go it asks the Navigation API (`navigation.canGoBack`) where there is one;
elsewhere it numbers each entry in its state's `at` as it is first reached and
keeps the furthest in sessionStorage, so anything that writes over an entry's
state carries `at` across. The pill lifts over the save bar and the toast while
they show, and the page takes its height again at the foot.

A page that fails to load says so in its place -- *That didn't load.* -- with
a Reload button, since a reload is what usually fixes it, and the error itself
underneath, small, for a bug report.

### Cards and dialogs

Both galleries are for scanning; the detail lives in a dialog. Clicking a card
anywhere — or its name, which is a real button, so the keyboard gets there too
— opens a native modal `<dialog>` with a close button, closed also by Esc or a
click on the backdrop. A click that ends a text selection does not open it:
that is someone copying a name. The dialog is shared (`js/dialog.js`) and
repaints whenever the store changes, keeping focus on the button just pressed,
so it never shows stale numbers. In Personalize, what a dialog is opened to
do — a material's steppers, a recipe's Craft button — is docked at its foot
and the rest scrolls under it, so a long list above never buries it. Its buttons act one at a time: a write
repaints the dialog only once it has reached IndexedDB, so until then a second
tap is ignored rather than crafting twice or taking stock below zero. The undo
toast moves inside an open dialog —
a modal sits in the top layer and makes the rest of the page inert, so a toast
left outside could be neither seen nor pressed.

### Cross-links

Every recipe named on the Materials page, and every material named on the
Recipes page and on Inventory's rows, is a link: tapping **Bear Batwing Chaps** on a
pelt's card lands on Recipes with that recipe already open, and tapping
**Perfect Bear Pelt** inside it comes straight back. They are real anchors
with real `href`s, so they can be middle-clicked, copied and tabbed to, and
drawn as the text around them with the underline turned most of the way down:
a card can carry a dozen, and a dozen loud links would be a page of blue.

A material named on Inventory opens its card there, at `#/inventory/<id>`,
rather than on Materials, so shutting it leaves you on your unsaved batch. It is
the same dialog either way (`views/material-dialog.js`). On Inventory its counts
include what is staged and not yet saved, as the rows do — its own steppers
write at once, and a `-` read off the saved count alone could take a stock
below zero once the batch lands.

What makes that work is that an open dialog is part of the address.
`#/recipes/<id>` is a page and a card, and every dialog in the app opens by
going there — including one opened by tapping a card on the page you are
already on, so there is one way in rather than two that can drift apart. The
address is also the way out: Back closes an open dialog, and closing one takes
the card out of the address without moving you off the page you are looking
at. Shutting a recipe you reached from a material is being done with that
recipe, not asking to be sent back to the material.

That leaves two ways to drop the card, and the history entry decides. Each one
the app pushes remembers what was underneath it. If that is the same page with
nothing open — a card tapped on the page you were already on — the entry is
handed back, because writing over it would leave it pointing where it already
pointed and Back would be a press that does nothing, once per card opened.
Anything else — a cross-link from the other page, a bookmark opened cold — is
written over in place: you stay put, and the entry left behind is a real one,
since what is beneath it is a different page. An id nothing answers to — a
stale bookmark, a recipe dropped from the reference data — leaves the page up
and quietly takes itself back out of the address.

### Materials

A material card is two captioned lists. **Used in** names the recipes it goes
into, ticked off as you make them, with the quantity spelled out when a recipe
takes more than one — `2x for Legendary Alligator Gambler's Hat`. Six are
shown; the five materials that go into more ask for the rest with a link, and
an opened list survives a rerender. **Vendors** has a row per vendor that
still wants it — `Pearson: 0/2` — with that vendor's colour down the left edge
and a progress bar on the right.

The dialog adds what the card leaves out: the animal, quality, type and the
weapon that leaves it unspoiled — or, for a fish, the bait or lure that
catches it. A material that comes off several animals (fat, the meats, Flight
Feather) lists them instead, each with its own weapon or bait. A plant does the
same: Sage, Currant and Ginseng list the plants they are picked from, and one
picked from a single plant names it beside the title. Every animal's and every
plant's name links to its page on the Red Dead wiki, in a new tab, with an
arrow out of a box after it so a link that leaves the guide says so; a recipe
with a wiki page links it the same way from its Type. Then every recipe with a Crafted / Not crafted
checkbox; the verdict, *You need to go hunting!* and its siblings; and, docked
at the foot, each vendor's demand against what you hold where it draws from —
the Fence names your Satchel. The dialog's own copy of the recipe list spells out `1x` too, unlike
the card's: a bare name there reads as though the amount were left off rather
than being one, where the card stays tight on room for a list that can run to
a dozen recipes. Each station row has `-` and `+ Add to Trapper` buttons. These write
at once, one ledger row per tap with an undo toast, rather than staging a
batch as Inventory does: here you are logging one thing and looking straight
at the result. In personal mode a station with nothing left to make still
shows, as *needs no more*, since you may be holding some there to sell.

The tabs are Animal Materials, Plants and Misc. Items — a hunting trip, a walk,
and a shop or a detour — each carrying the count that matches the current
filters, so a search that landed on another tab is visible rather than lost.
Misc. Items holds the supplies: ammunition and throwables, liquor, and the
collectables, each with a link to its wiki page. The category filter lists the
animal parts (Pelt, Hide, Meat, Fat, Feather, …) and the three kinds of supply,
which have no part, in one alphabetical list, each kind named as its dialog
names it (Ammo & throwables, Collectable, Liquor); picking a category also
switches to the tab its materials are on.

A material used in campfire recipes gets a **Campfire** block on its card
showing how many you hold in the Satchel, and a Campfire row in the dialog —
*Use it in Campfire, have 3 / in your Satchel*, worded as something to do with
your own count rather than as a vendor asking — with the same `-` /
`+ Add to Satchel` buttons. The Campfire never *needs*
anything, so it adds nothing to the verdict, and a material used only there
is never Still needed or Done: it shows under All, always.

### Recipes

Two tabs: **Vendor recipes**, made once and worked towards, and **Campfire**,
made at your own fire as often as you have the ingredients. Each tab carries
its count of the current matches, and has its own categories. A count that
changes flashes on a wash of the accent, so a search that fills a tab you are
not on still catches the eye; Materials' three tabs do the same. The vendor chips
and the Ready / Crafted chips only appear on the vendor tab.

A campfire recipe is only ever looked up. It has no switch and no Craft
button, is never crafted, and its price is labelled *Recipe*: it is
what the recipe cost to buy, once. Where it takes any one of several
ingredients the line reads `2x ANY OF Currant (1) / Prairie Poppy (2)`, with how many of each you hold in the Satchel; the tick
means one of them alone covers the amount, since a slot cannot be made up from
a mix.
In personal mode a campfire card ends, under a rule, with how many you can make
from the Satchel as it stands -- each slot's holding over what it takes, rounded
down, and the smallest of those, a slot of alternatives counting the one held
most -- and the dialog repeats it under Comments.

A vendor recipe card has its name with its vendor's icon, its price, its buff and an
**Ingredients** list with have/need tallies. A crafted recipe is dimmed,
carries the *Crafted* checkbox, and sorts to the bottom.
The card has no buttons.

The dialog lays out the type, vendor, set and price, the description, the
ingredients, and what you can do:

- **Craft**, docked at the foot of the dialog, spends the ingredients from the
  station's own stock and marks the recipe done, as one commit with undo. It is
  always present and disabled when
  it cannot be used, with the reason written beside it — what is still
  missing, or that the recipe is made — rather than in a tooltip a
  phone cannot show.
- **The switch** in the corner, *Put back / Crafted*, appears once a recipe
  is made. Putting back refunds the ingredients and wants the recipe again.
  There is no Skip: it was removed in 1.0.3. Skip marks already stored on a
  device are dropped when it loads, and an older backup that holds them
  restores them as wanted, saying so in the preview.

Once a recipe is crafted its ingredient list drops the checkboxes and
tallies: the ingredients were spent making it, and a row of them still marked
short under something already made reads as a shortfall.

A recipe that is done stops asking for its materials, so it drops out
of the Materials screen. Demand is per station, so that only removes the demand
at *that* station: a material two recipes want still shows for the other one.

### Filtering and sorting

Both galleries share one toolbar: the search box on a row of its own, then a
category dropdown headed **Filters**, then **All | Pearson, Trapper, Fence |
the personal filters**, then the sort and **Clear**, all left-aligned, with
the count on the right. Inventory has the same search box, Filters and sort. A
single rule separates each group of chips from the one before it, and a double
rule sets off All, which stands over the groups after it, and the sort, which
orders the list rather than narrowing it. Each group of chips is a radio that
can be switched off: tap the pressed chip and that group lets everything
through. All switches off both groups, and is lit while neither narrows the
list. Clear, shown only while something narrows the list, resets the search,
the category and the chips at once; the sort and the tab stay. The category
dropdown offers only the categories the other filters leave, and a vendor or
progress chip that leaves the chosen category empty lets it go back to Every
category (a search does not: a half-typed word should not lose it).
On Recipes' vendor tab the same dropdown also holds the sixteen outfits,
under an *Outfits* heading after the categories (*Categories*), narrowing the
list to that outfit's pieces. One menu, one pick: an outfit is chosen instead
of a category, not as well. The outfits follow the categories' rule -- only
those with a piece the other filters leave are offered, and a chip that leaves
the chosen one empty lets it go -- and, like a category, an outfit is dropped
on the way to the Campfire tab, which has none.
A group that wraps to the start of a line drops its rule there: CSS cannot see
a wrap, so `toolbar.wireRules` marks it `.line-start`, measuring with every
rule showing so a group cannot flicker between the two.
The Materials search matches a material's name, and the animals it comes from
from the start of a word, so *wolf* finds Big Game Meat as well as the wolf
pelts and *perch* finds Flaky Fish Meat, while *ox* finds Prime Beef Joint
through the Ox without dragging in Stringy Meat through the Fox. Plants count
the same way: *red* finds Sage through Red Sage, *golden* finds Currant.
Inventory's search follows the same rule. The Recipes search also reads sets,
vendors, buffs and ingredients, and the plants behind them. On a desktop the
search box takes the focus when you arrive on a page; on a phone it does not,
since that would bring the keyboard up over the list.
In personal mode Materials filters to **Still needed** or **Done** — a
material whose recipes are all crafted moves to Done rather than
vanishing — and Recipes to **Ready to craft** or **Crafted**. With neither
chosen, every material shows, finished with or not. With a vendor chosen,
Still needed and Done ask that vendor alone, and a card's done tick and the
Still needed sort follow suit: Trapper with Done is what the Trapper needs no
more of, whatever Pearson thinks of it.

Sorting is a field and a direction rather than a list of every combination:
Materials by what is still needed, quality or name; Recipes by name or by how
many items they swallow. On the Campfire tab in Personalize, *Materials needed*
counts need less have instead, at the recipe's tightest slot, so what you can
cook from the Satchel right now sorts first (nothing marks a campfire recipe
made). Both open on name, A–Z. The direction button says what it does — "Most
first", "Legendary first", "A-Z" — each field starts in the direction you
nearly always want, and the choice is remembered per screen.

The filters are remembered too, but only for the session: the search text,
the tab, the vendor and progress chips and the category on Materials and
Recipes, the outfit on Recipes, and the search and category on Inventory, are kept in
`sessionStorage`, so going to another page and coming back finds each list as
it was left. They last as long as the browser tab does, and no backup carries
them: a sort is how you like a list, a filter is what you were looking for just
now. A kept value that no longer fits (a station or category that is gone) is
dropped on the way back in rather than trusted.

Both galleries show 20 cards at a time, with Show more adding another 20 and
Show less returning to the first 20. Changing a filter, a tab or the sort starts
the list over at 20; a store change — crafting something — does not, so you keep
your place.

### Inventory

Inventory lists what you are holding at the selected location first — *In the
Satchel*, *With Trapper*, *With Pearson*, each with a count of the rows under
it — then what you logged recently, so it reads as a stock list rather than
only a search box. *Recently Touched* starts shut: its title is a toggle with a
chevron, its count shows either way, and whether it is open is kept per device,
like the location. Each row also reports how many have passed through your
hands there and how many went into crafting, read from `inventory_totals` — the
same ledger as `inventory`, without the balance's habit of dropping rows that
netted to zero. `qty <= gathered` holds by construction, since one sums every
delta and the other only the positive ones.

Under the search box sit the same category dropdown Materials has, plus
*Plants* (a tab of its own on Materials), offering only the categories the
lists on screen hold, and a sort: name, quality
(Legendary first or last) or quantity held (most or least first), remembered
like the others. The category narrows every list; the sort orders the main one
and the search matches, while *Recently Touched* keeps its newest-first order.
Quantity sorts on the saved count, not one with a staged change folded in, so a
row never jumps out from under the stepper being tapped — it settles on Save.

Inventory stages rather than writes. Steppers adjust a pending batch; Save
commits the lot as one SQLite transaction and one IndexedDB transaction, one
ledger row per material and location however many taps went into it. Undo works
at the level of the commit. Staged edits survive a tab switch — a dot appears on
the Inventory tab — and the browser warns before you close the page with any
outstanding.

A material a vendor wants can be handed over rather than counted twice. Its row
carries a **Transfer to** button — an outlined pill with the icon of each place
it can go, where the stepper is filled squares, so the two are told apart by
shape before anyone reads them; on a phone it sits under the name, a row's width
from the stepper. It opens a small panel (a sheet along the bottom on a phone)
naming the material, where it is moving from and how many are there, with a
labelled stepper per destination: from the Satchel to whichever of Pearson and
the Trapper want it, or from a vendor back to the Satchel. The Fence gets none —
it spends straight from the Satchel. A transfer stages like any other change and
saves as two ledger rows, one out and one in, both `move`; sending some back
before saving cancels against what is already staged rather than piling up. The
button only shows while there is something to move or something on its way out.

A plus is recorded as the thing that most likely caused it (`kill` for an animal
material, `loot` otherwise); a minus as a `correction`, since that is nearly
always what it is. The same rule (`store.reasonFor`) holds for the buttons in a
material's dialog, and every screen names a location the same way: *in the
Satchel*, *with Pearson*.

### Stats, Settings and the ledger

The tab bar's fourth tab is **More**, a menu of the two pages not used every
visit: **Stats** and **Settings**. It is a plain `<details>`, so it opens with
no script at all -- the static pages share its markup -- and `js/more-menu.js`
shuts it on a tap outside, Esc, or a page picked. The tab is lit while either
of its pages is showing.

**Stats** is a scoreboard over the same ledger and targets, a page of its own
(`#/stats`), shown only in Personalize: in General it says, in a line, to turn Personalize on to see them
and offers **Turn on Personalize** -- no account or sign-in, the same switch as
the masthead's. It shows materials
held, recipes crafted against the 165 that can be, money
spent crafting, and how many of the sixteen wearable outfits are complete —
every piece in a set crafted, not just started -- and how many legendary
animals are completed: every vendor recipe made from one crafted, which is
stricter than Animals done below, where stock held for the rest also counts --
in as many columns as the
width allows, a thin rule between each. Below that come **Animals done**, **By
category**, **Outfits** and **Materials needed**, in that order. **Outfits** lists
all sixteen by name, each with its pieces crafted out of its four or five and a
bar, under a *Completed* count of its own; each name opens Recipes on just
that outfit's pieces, by writing the session's kept Recipes filters as the
vendor tab and that outfit alone. **By category** has
a bar each -- the categories grouped under the vendor who sells them,
Pearson, Trapper, then Fence, since each category belongs to just one, each
group headed by its vendor's own count, without a bar, trailed by a rule. **Animals done** lists the animals
and birds with nothing left to hunt them for. One is done once every Pearson,
Trapper and Fence recipe made from it is either crafted or covered by what is
already held where its vendor draws from (the Fence on the Satchel), pooled per
material and place so two recipes cannot both count one pelt. Each done animal is listed by name alone, in By
category's grid, edged on the left: green when every recipe is crafted, the
plain edge By category's rows wear when it is done on stock, still to craft. The tallies follow the same rule: an
Legendary Animals, Perfect Animals, Birds or category row is edged plain until it is complete,
then green; the vendor rows heading By category keep their vendor's colour. A legendary is its own hunt, so
the Legendary Wolf is counted and listed apart from the wolf (under a
*Legendary animals* caption, listed before *Perfect animals and birds*, so its name
just says Wolf), by whether the
material is stamped Legendary; tallies are Legendary Animals, Perfect Animals and Birds. No
material a vendor wants comes from more than one animal, so an animal is never
held up by a recipe another could have supplied; fish feed no vendor recipe,
so none appear. All of it, the outfit count
included, only ever counts the one-time vendor recipes: a campfire recipe has
no crafted/not-crafted state to tally (see Two layers, above), so it sits
outside every number on this page. Categories are stored singular (`Boot`,
not `Boots`) so the Recipes filter reads as one kind of thing; this page
pluralises them back on the way out, since a tally is a count of several.

**Materials needed** is the shortlist: every material it takes to craft every
Pearson, Trapper and Fence recipe -- 109 materials, 370 pieces -- the kind of
list players keep by hand, derived from the recipes so it never drifts from
them. It counts the full total whatever is crafted: a crafted recipe's
materials count as covered, and the rest are covered by what is held where that
vendor draws from (the Fence on the Satchel), pooled per material so two
recipes cannot both count one pelt. An *All vendors* tally heads it, then a fold
per vendor, closed at first, its count on the fold in its colour; which are open
is kept for the visit, across repaints. Inside, the materials are grouped by
kind, the biggest hunts first -- Legendary, Perfect, Feathers, Other animal
parts, Misc. items -- the
caption naming the quality so a row says Rat Pelt, not Perfect Rat Pelt. A row
is its name and covered/total, no bar, edged green once all of it is covered.
The `vendor_needs` view says what covered means.

The ledger opens as a dialog from the *Ledger entries* count in Stats — it is
the one thing here that grows without limit, and a page that is mostly history
buries the controls underneath it. It lists what changed, where, when and why,
newest first and paged, with the recipe named on a crafting row. An entry naming
a material this build does not know is shown with its raw slug and flagged,
rather than quietly disappearing. It is read-only: the ledger is append-only by
design, so a mis-entry is corrected with another row or undone from the toast at
the time, not edited afterwards.

Settings is also where the personal layer can be moved. **Take it with you**
says when this device was last backed up and how many changes have been made
since. Export writes the whole ledger as JSON, in a `.txt` file named for the moment it
was taken on the reader's own clock and the device it came from —
`rdr2_inventory_2026-10-05_18-36-09_firefox-android.txt`. The date comes
first, so a folder of backups from several devices lists in the order they were
taken; the time is hyphenated since Windows refuses a colon, and to the second
so two backups on one day never overwrite each other. The device is the browser and system read from the
user-agent string, since a page is never told a device's own name, and the file
carries it too ("device": "Firefox on Android") so the import preview can say
where a backup came from. It is the ledger rather than the balances because the
balances are derived from it: exporting only those would lose the history
behind "8 gathered - 1 crafted". The file also carries how each list was
sorted (`"sorts": {"recipes": "materials:asc"}`), so the same person restoring
on another device gets Materials, Recipes and Inventory back in the order they
left them;
the other preferences (theme, location) stay with the device.

On a phone, the masthead's **Back up** (and **Send to an app** in Settings)
hands the file to the system share menu instead of the downloads folder, so
one more tap saves it to Google Drive, Dropbox or a message to yourself. A
computer keeps the plain download, since its sync folders are already a
step away. The file is `.txt` rather than `.json` because Chrome only shares
a short list of file types and JSON is not on it (on Android `canShare()`
even approves a `.json`, refusing only once `share()` is called); downloads
are `.txt` too, so every device fills a backup folder with the same kind of
file. Backups made before 1.0.21 are `.json`, and both restore inputs still
accept them: the import reads the text inside, not the extension. If the menu still
will not open, the file is downloaded and the toast names the error. Closing the share menu without picking an app does not
count as a backup. A
copy-to-clipboard button sits beside it, because `<a download>` is unreliable on
iOS, and a paste box sits beside the file picker for the same reason.

Bringing a backup back has four ways in and one way through, `js/import.js`:
**Import** in the masthead (in Personalize, data or not, so a new device can
start from it), a file dropped anywhere on any page in either mode (an overlay
says where it will go while one is dragged over), Settings' **Bring it back**
(a file or pasted text), and Inventory's offer on an empty device. One file at a
time, as in the Money and Habit Trackers: of several dropped, the first is read
and the toast says the rest were not. A file that will not load says why in a
toast and changes nothing; on an empty device, with nothing to lose, a good one
loads straight away; otherwise the **Replace your data?** dialog asks first.
Every file input is out of sight but not `hidden`, so the keyboard reaches it.

Under the masthead, in Personalize once anything is logged, a strip says **Last updated**
and when, as the Money and Habit Trackers do: the newest ledger row or recipe mark
(`latestChange()`, the same stamp the Replace dialog sets beside a file's), on the reader's
own clock. It follows every write and restore; an undo deletes its row, so the time steps back
to the change before -- it says when the data was last added to. On a phone, with Import,
Back up and the switch all in the masthead, the three are drawn closer and their words set
tighter, and the name takes the smaller size it otherwise keeps for the narrowest phones;
below 350px the release number beside it steps aside (Settings still names it). The dialog's
table lets its row names wrap there, so the file's column is never pushed out of sight.

Import **replaces** rather than merges, and says so before it writes: a ledger
id counts up per device, so two devices' rows cannot be told apart and merging
would double anything imported twice. One device is the source of truth. A file
is inspected first — a `reason` the schema's CHECK would refuse is caught before
the transaction rather than halfway through it, and rows naming materials this
build does not know are reported rather than swallowed, since the ledger stores
slugs with no foreign key. The dialog sets the file beside this device in a
table, as the Money and Habit Trackers do: entries, crafted recipes, the last
change (the newest ledger or recipe stamp, `latestChange()` against the file's own)
and the backup, with the rows that differ tinted (`--diff-bg`, one per theme) and a
warning when this device's changes are newer than the file's. The sorts are replaced
with the rest, once the data has landed; a backup from before they were carried
leaves the device's own.

**Offline** says whether the guide is cached for use without a signal, and
which release that copy is. **Check for updates** asks the server for `sw.js`
and, through it, `js/version.js`, and always says what it found: the latest
version already, a newer one downloading now (then *ready, reload to start
using it*, with a Reload button), one already downloaded and waiting on a
reload, no connection, or a download that failed. A newer release installs as
soon as it is found; the open page keeps the code and database it loaded
until it is reloaded. The same tile says whether the browser has agreed to
keep this site's data rather than clearing it on its own.

**On your home screen**, a tile of its own just before **About** (which
holds the two dialogs, the tool version, links to the source and to the
issue tracker on GitHub, and the cookie settings),
installs the guide. Where the browser lends its install prompt (`beforeinstallprompt`: Chrome, Edge, Samsung Internet) it is a
real **Install** button; the event is kept rather than cancelled, so the
browser's own offer still shows for anyone who never opens Settings. Firefox
and Safari have no such event, so there the tile gives that browser's own
steps instead, from `js/device.js`. The home-screen name is *RDR2 Crafting*,
the manifest's `short_name` and, for iOS, `apple-mobile-web-app-title`; the
static pages link the manifest too, so adding one of them opens the app.

**Support the guide**, beside About, is the one tile lit in the accent and
holds the one filled button on the page: *Buy me a coffee*, a plain link to
buymeacoffee.com in a new tab. Not that site's widget or button image — those
load from its servers, which the policy blocks and the privacy promise rules
out. **More from the same maker**, the last tile, after the
acknowledgements, links to the Money Tracker and
the Habit Tracker in the README's words (`MORE_TOOLS` in `js/views/settings.js`).
