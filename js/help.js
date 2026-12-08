// ============================================================
// A round ? that shows a few lines of help on hover or focus --
// so a mouse, a keyboard (Tab) and a tap on a phone all see it --
// in place of a note that would sit on the page for good.  The
// same ? the Money and Habit Trackers use.
//
// The tip is drawn by CSS (app.css, .help-tip) on the button's
// hover and focus; this module only steers focus, from one set of
// listeners on the document, so a view that repaints its markup
// needs nothing wired up again:
//   - Safari neither focuses a button it clicks or taps nor blurs
//     one when the tap lands on something it cannot focus (text, a
//     card), so a click focuses the ? and a press elsewhere blurs it;
//   - a second tap on an open ? closes it, and so does Esc.
// Screen readers hear the tip as the button's description.
// ============================================================

import { esc } from './render.js';

/**
 * The ? and its tip.  `id` names the button, so a view that repaints
 * can put the focus -- and with it an open tip -- back where it was.
 */
export function helpTip({ id, label, text }) {
  return `
    <span class="help">
      <button type="button" class="help-btn" id="${esc(id)}" aria-label="${esc(label)}"
        aria-describedby="${esc(id)}-tip">?</button>
      <span class="help-tip" role="tooltip" id="${esc(id)}-tip">${esc(text)}</span>
    </span>`;
}

// Whether the ? was already open as this press began: then the click
// that follows closes it.  Read before the press moves the focus.
let wasOpen = false;

document.addEventListener('pointerdown', (event) => {
  const open = document.activeElement;
  const btn = event.target.closest?.('.help-btn');
  wasOpen = Boolean(btn) && btn === open;
  if (open?.classList?.contains('help-btn') && !open.parentElement.contains(event.target)) {
    open.blur();
  }
});

document.addEventListener('click', (event) => {
  const btn = event.target.closest?.('.help-btn');
  if (!btn) return;
  if (wasOpen) btn.blur();
  else btn.focus();
  wasOpen = false;
});

document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape' && document.activeElement?.classList?.contains('help-btn')) {
    document.activeElement.blur();
  }
});
