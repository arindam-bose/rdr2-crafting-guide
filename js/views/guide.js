// ============================================================
// About and How to use -- the two pages of words in Settings (under More).
//
// Dialogs, on the same plumbing as the ledger: opened from a line
// in the About tile, with no address of their own.  Fixed text,
// so nothing ever asks them to repaint.
// ============================================================

import { detailHead, detailSection } from '../render.js';
import { detailDialog } from '../dialog.js';

const ABOUT = `
  ${detailHead('About', 'This tool')}

  <div class="prose">
    <p>A companion for crafting in Red Dead Redemption 2's story mode. Every
      recipe Pearson, the Trapper and the Fence will make for you, and every
      one you can cook up at your own campfire, with what each one takes and
      where to find it.</p>
    <p>The game leaves you to remember which pelt goes to whom. This keeps
      the list for you: log what you carry, and the guide works out what you
      can craft right now and what you are still short of.</p>
  </div>

  ${detailSection('Private by design', `
    <div class="prose">
      <p>There is no account and no server behind it. The recipes ship with
        the page, and everything you log stays in this browser - nothing is
        uploaded, ever. Once it has loaded it works without a signal, and
        added to your home screen it opens like an app.</p>
      <p>The one thing that can go out is a visit count, and only if you
        accept the cookie banner: Google Analytics then sees which pages
        are opened, never what you log. Change your answer any time under
        <strong>Cookie settings</strong> in Settings (under More).</p>
      <p>The flip side is that your data lives only here. Use
        <strong>Back up</strong> at the top now and then, and keep the file
        somewhere safe.</p>
    </div>`)}

  ${detailSection('Where it comes from', `
    <div class="prose">
      <p>The reference data was gathered from community guides and wikis,
        credited under Acknowledgements in Settings (under More). It is a fan-made tool,
        not affiliated with or endorsed by Rockstar Games or Take-Two
        Interactive.</p>
      <p>Made with love by <a href="https://arindambose.com/" target="_blank"
        rel="noopener noreferrer">Arindam Bose</a>, powered by
        <a href="https://claude.ai" target="_blank" rel="noopener noreferrer">Claude</a>.</p>
    </div>`)}`;

const HOW_TO = `
  ${detailHead('Guide', 'How to use this tool')}

  ${detailSection('1. Pick a mode', `
    <div class="prose">
      <p><strong>General</strong>, where a first visit starts, is the plain
        reference: every recipe and every quantity. <strong>Personalize</strong>
        tracks what you have: cards show your stock against what each vendor
        wants, and anything crafted drops out of the way. Logging
        only works in Personalize. Switch between them at the top of any
        page.</p>
    </div>`)}

  ${detailSection('2. Find what you need', `
    <div class="prose">
      <p><strong>Materials</strong> lists everything there is to collect -
        animal parts, plants and supplies - with the recipes each one goes
        into and the vendors who still want it. Filter by vendor, or by
        what is still needed. Open a card to see where it comes from, and
        which weapon - or for a fish, which bait - brings it in perfect.</p>
    </div>`)}

  ${detailSection('3. Log what you gather', `
    <div class="prose">
      <p>Two ways, whichever suits the moment:</p>
      <ul>
        <li>In a material's card, <strong>+ Add</strong> and
          <strong>-</strong> log one at a time, straight away.</li>
        <li>On <strong>Inventory</strong>, pick the Satchel, Pearson or the
          Trapper, step the counts up or down, then <strong>Save</strong>
          them as one batch. <strong>Transfer to</strong> on a row hands
          items from your Satchel to the Trapper or Pearson - and on their
          pages, back again.</li>
      </ul>
      <p>Every change offers <strong>Undo</strong> for a few seconds.</p>
      <p><strong>Already well into the game?</strong> You can still bring the
        guide up to date with what you have crafted. For each item: on
        <strong>Inventory</strong>, pick the vendor who made it (the
        Satchel, for the Fence) and add the ingredients its recipe took.
        Then on <strong>Recipes</strong>, open that recipe and press
        <strong>Craft</strong>. It is marked crafted and the ingredients
        come back out, so your counts stay right.</p>
    </div>`)}

  ${detailSection('4. Craft', `
    <div class="prose">
      <p>On <strong>Recipes</strong>, <strong>Ready to craft</strong> shows
        what you can make right now. Open a recipe and press
        <strong>Craft</strong>: its ingredients are taken from that vendor's
        stock - the Fence draws on your Satchel - and it is marked crafted.
        <strong>Put back</strong> undoes a craft.</p>
      <p>The <strong>Campfire</strong> tab is for looking up: those recipes
        can be made as often as you like, so they are never ticked off. In
        Personalize, each one says how many you can make from what is in
        your Satchel.</p>
    </div>`)}

  ${detailSection('5. Keep a backup', `
    <div class="prose">
      <p><strong>Back up</strong> at the top saves everything to one file.
        A dot appears on it when a backup is due, and turns red when it is
        overdue. To bring a file back, use <strong>Bring it back</strong> in
        Settings (under More), or the restore button on an empty Inventory page.</p>
      <p><strong>Stats</strong>, under <strong>More</strong>, shows
        your progress in Personalize. On it,
        <strong>Ledger entries</strong> opens the full history of everything
        you have logged, an outfit's name opens its pieces on
        <strong>Recipes</strong>, and <strong>Materials needed</strong>
        lists everything the three vendors take, a vendor at a time.</p>
    </div>`)}`;

/** A dialog of fixed words.  Returns { open, destroy }, like the ledger's. */
function textDialog(html) {
  const dialog = detailDialog({ render: () => html });
  return {
    open: () => dialog.open('text'),
    destroy: dialog.destroy,
  };
}

export const aboutDialog = () => textDialog(ABOUT);
export const howToDialog = () => textDialog(HOW_TO);
