// ============================================================
// The undo toast.
//
// A material card's + and - write a ledger row the moment they are
// tapped, and Inventory's Save writes a whole batch at once.  This
// is what makes both safe: one tap to put it back.
// ============================================================

const DURATION = 6000;

let element = null;
let timer = null;

/**
 * Show a message, optionally with one action.
 *
 *   toast('Added 1 Perfect Beaver Pelt', { label: 'Undo', run: () => … })
 */
export function toast(message, action = null) {
  element ??= document.getElementById('toast');
  clearTimeout(timer);

  // A modal dialog sits in the top layer, above anything a z-index can
  // reach, and makes the rest of the page inert.  So while one is open
  // the toast lives inside it, or its Undo could be neither seen nor
  // pressed.
  const host = document.querySelector('dialog[open]') ?? document.body;
  if (element.parentElement !== host) host.append(element);

  const text = document.createElement('span');
  text.className = 'toast-text';
  text.textContent = message;
  element.replaceChildren(text);

  if (action) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'action';
    button.textContent = action.label;
    // An Undo is a write like any other, and can fail like one: say
    // so, rather than leave the tap looking as if it had worked.
    button.addEventListener('click', async () => {
      dismiss();
      try {
        await action.run();
      } catch (err) {
        console.error(err);
        toast('That did not go through - try again.');
      }
    });
    element.append(button);
  }

  // A way out that does not depend on waiting -- set off from the
  // action by a rule and a wide gap, so a thumb aimed at Undo cannot
  // land on it, or the other way round.
  const rule = document.createElement('span');
  rule.className = 'toast-rule';
  rule.setAttribute('aria-hidden', 'true');

  const close = document.createElement('button');
  close.type = 'button';
  close.className = 'toast-close close-btn';
  close.setAttribute('aria-label', 'Dismiss');
  close.textContent = 'x';
  close.addEventListener('click', dismiss);
  element.append(rule, close);

  element.hidden = false;
  timer = setTimeout(dismiss, action?.duration ?? DURATION);
}

/**
 * A newer release is cached and waiting: this page still runs the one
 * it loaded, so offer the reload that starts the new one.  Said when
 * the download lands (main.js) and when Settings' check finds one
 * already waiting.
 */
export function offerReload(version) {
  toast(`v${version} is ready. Reload to start using it.`,
        { label: 'Reload', run: () => location.reload(), duration: 15000 });
}

/** Whether a toast is up -- an Undo still on offer, say. */
export function showing() {
  return Boolean(element && !element.hidden);
}

// Back to the page when that dialog closes, still showing, so an Undo
// offered inside it stays in reach.  `close` does not bubble; capture
// sees it anyway.
document.addEventListener('close', (event) => {
  if (element && event.target.contains(element)) document.body.append(element);
}, true);

function dismiss() {
  clearTimeout(timer);
  if (element) element.hidden = true;
}
