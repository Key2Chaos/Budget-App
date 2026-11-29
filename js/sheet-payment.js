// One payment, opened from the Transactions tab: what the bank says about it, and what you can add —
// your own note, your share of it (when it isn't the payee group's), and its own tags. Undo after saving.
import { db } from './db.js';
import * as C from './calc.js';
import * as M from './model.js';
import { normalizeEntry, normalizeTags, cleanTag } from './schema.js';
import { showSheet, STARTER_TAGS, state, $, esc, money, fmtDate, toast, allTags, hasTag, sheet, closeSheet } from './core.js';
import { accountOfPayment, openSheet } from './sheet-entry.js';
import { snapshot, restore } from './groups.js';
import { reload } from './render.js';

const pct = n => `${Math.round(n * 10000) / 100}%`;

/** Open one payment (p) of a payee group (e). */
export function openPayment(p, e) {
  const groupShare = C.shareOf(e);
  const income = e.type === 'income';
  const signedAmount = (income ? 1 : -1) * p.amount; // as the bank saw it
  const acct = accountOfPayment(p, e);
  const facts = [
    ['Date', fmtDate(p.date)],
    ['Payee group', null],
    ['Account', !acct ? 'Logged by hand' : acct === 'unknown' ? 'Imported' : M.accountName(state.settings, acct)],
    ['Method', p.method || (p.source ? '' : e.method || '')],
    ['Bank’s text', p.note],
  ].filter(([k, v]) => v || k === 'Payee group');
  let tags = normalizeTags(C.ownTags(p, e));

  sheet.innerHTML = `
  <form id="payment" novalidate>
    <div class="sheet-head">
      <button type="button" class="link" data-close>Cancel</button>
      <h2 tabindex="-1" autofocus>${esc(p.payee ? M.keyTitle(state.settings, p.payee) : e.name)}</h2>
      <button type="submit" class="link strong">Save</button>
    </div>
    <div class="sheet-body">
      <p class="pay-big ${signedAmount < 0 ? 'neg' : 'pos'}">${signedAmount < 0 ? '−' : '+'}${money(Math.abs(p.amount))}</p>
      <section class="card list">${facts.map(([k, v]) => `<div class="row static pay-fact"><span class="muted">${k}</span>
        ${k === 'Payee group' ? `<button type="button" class="link" data-open-group>${esc(e.name)}</button>` : `<span>${esc(v)}</span>`}</div>`).join('')}
      </section>

      <section class="card form">
        <label class="field"><span>Your note</span>
          <input name="memo" maxlength="200" placeholder="e.g. Mum’s birthday present" value="${esc(p.memo || '')}" autocomplete="off"></label>
        <label class="field"><span>Your share</span>
          <input name="share" inputmode="decimal" placeholder="${esc(pct(groupShare))}" value="${Number.isFinite(p.share) ? esc(String(p.share)) : ''}" aria-label="Your share of this payment, in percent"><i class="suffix">%</i></label>
      </section>
      <p class="fine pad-x" id="shareNote"></p>

      <div class="group-title">Tags <span class="muted">— on this payment only</span></div>
      <section class="card form">
        <div class="tag-edit">
          ${(e.tags || []).map(t => `<span class="chip tiny" title="From the payee group">#${esc(t)}</span>`).join('')}
          <span id="tagChips"></span>
          <input id="tagInput" placeholder="Add tag…" autocomplete="off" autocapitalize="none" enterkeyhint="done" aria-label="Add tag">
        </div>
      </section>
      <div class="tag-suggest" id="tagSuggest"></div>
      ${(e.tags || []).length ? '<p class="fine pad-x">Grey tags come from the payee group: change them there.</p>' : ''}
      <p class="form-error" id="payError" role="alert"></p>
    </div>
  </form>`;

  const form = $('#payment');
  const tagInput = $('#tagInput', form);
  const readShare = () => {
    const v = form.share.value.replace('%', '').trim();
    return v === '' ? null : Number(v);
  };
  const syncShare = () => {
    const s = readShare();
    const ok = s === null || (Number.isFinite(s) && s >= 0 && s <= 100);
    const yours = (s === null ? groupShare : s / 100) * p.amount;
    $('#shareNote', form).textContent = !ok ? 'Your share is a percentage from 0 to 100.'
      : s === null ? `Same as the payee group (${pct(groupShare)}): ${money(yours)} is yours.`
      : `${money(yours)} of ${money(p.amount)} is yours. Only this payment; the payee group stays at ${pct(groupShare)}.`;
  };
  const renderTags = () => {
    $('#tagChips', form).innerHTML = tags.map(t =>
      `<button type="button" class="chip on" data-remove-tag="${esc(t)}" aria-label="Remove tag ${esc(t)}">#${esc(t)} <span aria-hidden="true">×</span></button>`).join('');
    const q = cleanTag(tagInput.value);
    $('#tagSuggest', form).innerHTML = [...new Set([...allTags(), ...STARTER_TAGS])]
      .filter(t => !tags.includes(t) && !hasTag(e, t) && (!q || t.includes(q))).slice(0, 12)
      .map(t => `<button type="button" class="chip" data-add-tag="${esc(t)}">+ #${esc(t)}</button>`).join('');
  };
  const addTags = list => { tags = normalizeTags([...tags, ...list].filter(t => !hasTag(e, cleanTag(t)))); tagInput.value = ''; renderTags(); };
  syncShare();
  renderTags();

  form.addEventListener('input', ev => {
    if (ev.target.name === 'share') syncShare();
    if (ev.target === tagInput) {
      if (tagInput.value.includes(',')) addTags(tagInput.value.split(','));
      else renderTags();
    }
  });
  form.addEventListener('keydown', ev => {
    if (ev.target !== tagInput) return;
    if (ev.key === 'Enter') { ev.preventDefault(); if (tagInput.value.trim()) addTags([tagInput.value]); }
    else if (ev.key === 'Backspace' && !tagInput.value && tags.length) { tags.pop(); renderTags(); }
  });
  form.addEventListener('click', ev => {
    const rm = ev.target.closest('[data-remove-tag]');
    const add = ev.target.closest('[data-add-tag]');
    if (rm) { tags = tags.filter(t => t !== rm.dataset.removeTag); renderTags(); }
    else if (add) addTags([add.dataset.addTag]);
    else if (ev.target.closest('[data-open-group]')) openSheet(state.entries.find(x => x.id === e.id) || e, 'transactions');
    else if (ev.target.closest('[data-close]')) closeSheet();
  });
  form.addEventListener('submit', async ev => {
    ev.preventDefault();
    if (tagInput.value.trim()) addTags([tagInput.value]);
    const share = readShare();
    if (share !== null && !(Number.isFinite(share) && share >= 0 && share <= 100)) {
      $('#payError', form).textContent = 'Your share is a percentage from 0 to 100.';
      return form.share.focus();
    }
    await savePayment(p, e, { memo: form.memo.value.trim(), share, tags });
  });

  showSheet();
}

/** Save the payment's note, share and own tags, with Undo. */
async function savePayment(p, e, { memo, share, tags }) {
  const group = state.entries.find(x => x.id === e.id);
  if (!group) return closeSheet();
  const before = snapshot([group.id]);
  const { memo: m0, share: s0, tags: t0, ...rest } = p;
  const next = { ...rest, ...(memo ? { memo } : {}), ...(share !== null ? { share } : {}), ...(tags.length ? { tags } : {}) };
  const same = (m0 || '') === memo && (s0 ?? null) === share && (t0 || []).join() === tags.join();
  closeSheet();
  if (same) return;
  await db.putEntry(normalizeEntry({ ...group, payments: (group.payments || []).map(x => (x.id === p.id ? next : x)), updatedAt: new Date().toISOString() }));
  await reload();
  toast('Payment saved', { undo: async () => {
    await restore(before);
    await reload();
    toast('Payment put back as it was');
  } });
}
