// Screen readers (VoiceOver): amounts read as "minus $86.40" / "plus" / "about", and the segmented
// controls say which option is on. Screens are drawn as HTML strings in many places, so this runs
// after anything is drawn, rather than every screen doing it itself.

/** The signs amounts start with, and what to say for them. U+2212 "−" isn't reliably spoken. */
const SAY = { '−': 'minus', '+': 'plus', '≈': 'about' };
const SIGNS = /[−+≈]/;
/** Where amounts are shown. */
const AMOUNTS = ['.row-amt', '.tx-amt', '.pd-amt', '.pd-left', '.imp-amt', '.g-amt', '.g-per', '.summary-grid .v', '.pay-big',
  '.a-out', '.a-in', '.tx-g-v', '.tx-g-total > span', '.yoy-row > span', '.cat-note', '.c-tip-row b', '.ro-grid > span', '.balance-total'].join(',');

/** Give each sign in an amount a spoken word, and hide the symbol from screen readers. The text stays the same. */
export function speakAmounts(root) {
  for (const el of root.querySelectorAll(AMOUNTS)) {
    if (el.dataset.spoken) continue;
    el.dataset.spoken = '1';
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    const texts = [];
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      if (SIGNS.test(n.nodeValue) && !n.parentElement.closest('.say, [aria-hidden=true]')) texts.push(n);
    }
    for (const n of texts) {
      const frag = document.createDocumentFragment();
      // a sign right before an amount: a currency symbol or a digit, maybe after "≈" ("−≈$12.99")
      for (const part of n.nodeValue.split(/([−+≈](?=[≈\s]*[^\s\w]|[≈\s]*\d))/u)) {
        if (SAY[part]) {
          // The word is CSS generated content (styles.css, .say): spoken, but not part of the text you copy
          const say = document.createElement('span'); say.className = 'say'; say.dataset.say = SAY[part];
          const vis = document.createElement('span'); vis.setAttribute('aria-hidden', 'true'); vis.textContent = part;
          say.append(vis);
          frag.append(say);
        } else if (part) frag.append(part);
      }
      n.replaceWith(frag);
    }
  }
}

/** Segmented controls are groups of buttons, one "on": say which (aria-pressed). Tabs say it themselves. */
export function markSegments(root) {
  for (const b of root.querySelectorAll('.seg button:not([role])')) {
    const on = b.classList.contains('on') ? 'true' : 'false';
    if (b.getAttribute('aria-pressed') !== on) b.setAttribute('aria-pressed', on);
  }
}

/** Keep doing both as the page and the sheet are redrawn. */
export function watchA11y(...roots) {
  let queued = false;
  const run = () => { queued = false; for (const r of roots) { speakAmounts(r); markSegments(r); } };
  const mo = new MutationObserver(() => { if (!queued) { queued = true; queueMicrotask(run); } });
  for (const r of roots) mo.observe(r, { childList: true, subtree: true, attributes: true, attributeFilter: ['class'] });
  run();
}
