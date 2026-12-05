// One payment, opened from the Transactions tab: what the bank says about it, and what you can add —
// your own note, your share of it (when it isn't the payee group's), its own tags, and a split
// (part of it in another payee group). Undo after saving, splitting or joining back.
import { db } from './db.js';
import * as C from './calc.js';
import * as M from './model.js';
import { normalizeEntry, normalizeTags, cleanTag } from './schema.js';
import { saveSettings, showSheet, STARTER_TAGS, state, $, esc, uid, money, fmtDate, toast, allTags, hasTag, sheet, closeSheet, newGroup } from './core.js';
import { accountOfPayment, openSheet } from './sheet-entry.js';
import { snapshot, restore, partsOf, findPayment, splitPayment, joinBack, removeEmptyGroups, removedNote } from './groups.js';
import { pickGroup } from './picker.js';
import { suggestCategory } from './importer.js';
import { reload } from './render.js';

const pct = n => `${Math.round(n * 10000) / 100}%`;

/** Open one payment (p) of a payee group (e). */
export function openPayment(p, e) {
  const groupShare = C.shareOf(e);
  const income = e.type === 'income';
  const signedAmount = (income ? 1 : -1) * p.amount; // as the bank saw it
  const acct = accountOfPayment(p, e);
  const byHand = !p.source; // logged by hand: you can say who it was paid to and from which account
  const facts = [
    ['Date', fmtDate(p.date)],
    ['Payee group', null],
    ['Account', byHand ? '' : acct === 'unknown' ? 'Imported' : M.accountName(state.settings, acct)],
    ['Method', p.method || (p.source ? '' : e.method || '')],
    ['Bank’s text', p.note],
  ].filter(([k, v]) => v || k === 'Payee group');
  let tags = normalizeTags(C.ownTags(p, e));
  // A split: the payment it came from (or this one) and every part, wherever they are now
  const home = p.splitOf ? findPayment(p.splitOf) : { p, e };
  const pieces = home ? [home, ...partsOf(home.p.id)] : [{ p, e }];
  const bankTotal = Math.abs(pieces.reduce((s, x) => s + (x.e.type === 'income' ? 1 : -1) * x.p.amount, 0));

  sheet.innerHTML = `
  <form id="payment" novalidate>
    <div class="sheet-head">
      <button type="button" class="link" data-close>Cancel</button>
      <h2 tabindex="-1" autofocus>${esc(p.payee ? M.keyTitle(state.settings, p.payee) : e.name)}</h2>
      <button type="submit" class="link strong">Save</button>
    </div>
    <div class="sheet-body">
      <p class="pay-big ${signedAmount < 0 ? 'out' : 'pos'}">${signedAmount < 0 ? '−' : '+'}${money(Math.abs(p.amount))}</p>
      <section class="card list">${facts.map(([k, v]) => `<div class="row static pay-fact"><span class="muted">${k}</span>
        ${k === 'Payee group' ? `<button type="button" class="link" data-open-group>${esc(e.name)}</button>` : `<span>${esc(v)}</span>`}</div>`).join('')}
      </section>

      ${byHand ? `<section class="card form">
        <label class="field"><span>Payee</span>
          <input name="payee" list="dl-payees" placeholder="${esc(e.name)}" value="${esc(p.payee ? M.keyTitle(state.settings, p.payee) : '')}" autocomplete="off" maxlength="60"
            aria-label="Who it was paid ${e.type === 'income' ? 'by' : 'to'}"></label>
        <datalist id="dl-payees">${M.payeesOf(state.settings).filter(x => !x.rule).map(x => `<option value="${esc(M.payeeTitle(x))}">`).join('')}</datalist>
        <label class="field"><span>Account</span>
          <select name="account" aria-label="Which account it was paid ${e.type === 'income' ? 'into' : 'from'}">
            <option value="">None — logged by hand</option>
            ${M.accountsOf(state.settings).filter(a => !a.archived || (acct && a.key.toLowerCase() === acct.toLowerCase()))
              .map(a => `<option value="${esc(a.key)}" ${acct && a.key.toLowerCase() === acct.toLowerCase() ? 'selected' : ''}>${esc(a.name)}</option>`).join('')}
          </select></label>
      </section>
      <p class="fine pad-x">Logged by hand. Say who it was paid ${e.type === 'income' ? 'by' : 'to'} and from which account, so it shows
        with them on Transactions, Payees and Accounts.</p>` : ''}

      <section class="card form">
        <label class="field"><span>Your note</span>
          <input name="memo" maxlength="200" placeholder="e.g. Mum’s birthday present" value="${esc(p.memo || '')}" autocomplete="off"></label>
        <label class="field"><span>Your share</span>
          <input name="share" inputmode="decimal" placeholder="${Math.round(groupShare * 10000) / 100}" value="${Number.isFinite(p.share) ? esc(String(p.share)) : ''}" aria-label="Your share of this payment, in percent"><i class="suffix">%</i></label>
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
      <div class="group-title">Split</div>
      ${pieces.length > 1 ? `<section class="card list">${pieces.map(x => `<div class="row static pay-fact ${x.p.id === p.id ? 'on' : ''}">
          <span>${esc(x.e.name)}${x.p.id === p.id ? ' <span class="muted">(this one)</span>' : ''}</span><span>${money(Math.abs(x.p.amount))}</span></div>`).join('')}
        <div class="row static pay-fact"><span class="muted">The bank’s payment</span><span>${money(bankTotal)}</span></div>
      </section>
      ${p.splitOf && home ? `<button type="button" class="btn" data-join>Join back into ${esc(home.e.name)}</button>` : ''}` : ''}
      <section class="card form">
        <label class="field"><span>Split off</span>
          <input name="splitAmount" inputmode="decimal" placeholder="0.00" autocomplete="off" aria-label="Amount to split off into another payee group"></label>
      </section>
      <button type="button" class="btn" data-split>Choose payee group…</button>
      <p class="fine pad-x">Put part of this payment in another payee group, e.g. a gift card bought with the groceries. The bank’s
        payment stays as one: the parts add up to it.</p>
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
    else if (ev.target.closest('[data-split]')) split(p, e, form);
    else if (ev.target.closest('[data-join]')) join(p, e);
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
    await savePayment(p, e, { memo: form.memo.value.trim(), share, tags,
      ...(byHand ? { payeeName: form.payee.value, account: form.account.value } : {}) });
  });

  showSheet();
}

/**
 * The payee key for a name typed on a payment logged by hand: a payee you already have (by its name
 * or the bank's spelling), else a new one, put in the payment's group. { key, payees } — payees is
 * the new list when one was added. A blank name is no payee.
 */
export function payeeForName(name, groupId, newId = uid) {
  const n = String(name ?? '').replace(/\s+/g, ' ').trim();
  if (!n) return { key: null, payees: null };
  const lc = n.toLowerCase();
  const found = M.payeesOf(state.settings).find(x => M.payeeTitle(x).toLowerCase() === lc)
    || M.payeesOf(state.settings).find(x => x.keys.some(k => k.toLowerCase() === lc));
  if (found) return { key: found.keys[0], payees: null };
  const key = `hand:${lc}`; // never a bank's spelling, so imports don't mix it up with one
  const existing = M.payeeByKey(state.settings, key);
  if (existing) return { key, payees: null };
  return { key, payees: [...M.payeesOf(state.settings), { id: newId(), name: n, keys: [key], groupId, rule: null }] };
}

/** Save the payment's note, share and own tags (and, logged by hand, its payee and account), with Undo. */
async function savePayment(p, e, { memo, share, tags, payeeName, account }) {
  const group = state.entries.find(x => x.id === e.id);
  if (!group) return closeSheet();
  const before = snapshot([group.id]);
  const { memo: m0, share: s0, tags: t0, ...rest } = p;
  const next = { ...rest, ...(memo ? { memo } : {}), ...(share !== null ? { share } : {}), ...(tags.length ? { tags } : {}) };
  let payees = null;
  if (payeeName !== undefined) {
    const pk = payeeForName(payeeName, group.id);
    payees = pk.payees;
    delete next.payee; delete next.account;
    if (pk.key) next.payee = pk.key;
    if (account) next.account = account;
  }
  const same = (m0 || '') === memo && (s0 ?? null) === share && (t0 || []).join() === tags.join()
    && (p.payee || null) === (next.payee || null) && (p.account || null) === (next.account || null);
  closeSheet();
  if (same) return;
  if (payees) { state.settings.payees = payees; await saveSettings(); }
  await db.putEntry(normalizeEntry({ ...group, payments: (group.payments || []).map(x => (x.id === p.id ? next : x)), updatedAt: new Date().toISOString() }));
  await reload();
  toast('Payment saved', { undo: async () => {
    await restore(before);
    await reload();
    toast('Payment put back as it was');
  } });
}

/** Split the amount typed in off this payment, into a payee group chosen with the picker. */
async function split(p, e, form) {
  const err = $('#payError', form);
  const x = C.parseAmount(form.splitAmount.value);
  if (!(x > 0 && x < Math.abs(p.amount) - 0.005)) {
    err.textContent = `Type the amount to split off: more than 0 and less than ${money(Math.abs(p.amount))}.`;
    return form.splitAmount.focus();
  }
  err.textContent = '';
  const choice = await pickGroup({ title: `Put ${money(x)} in`, type: e.type, exclude: [e.id] });
  if (!choice) return;
  const from = state.entries.find(g => g.id === e.id);
  const pay = from?.payments.find(q => q.id === p.id);
  const dest = choice.create
    ? newGroup({ name: choice.create, type: e.type, start: p.date, fromImport: true, category: suggestCategory(choice.create, e.type) })
    : state.entries.find(g => g.id === choice.id);
  if (!pay || !dest) return;
  const before = snapshot([e.id, dest.id]);
  await splitPayment(pay, from, Math.sign(pay.amount) * x, dest, uid());
  closeSheet();
  await reload();
  toast(`Split ${money(x)} off into ${dest.name}`, { undo: async () => {
    await restore(before);
    await reload();
    toast('Split undone');
  } });
}

/** Add this part back to the payment it was split from. */
async function join(p, e) {
  const home = findPayment(p.splitOf);
  if (!home) return;
  const before = snapshot([e.id, home.e.id]);
  await joinBack(p, state.entries.find(g => g.id === e.id) || e);
  closeSheet();
  await reload();
  const removed = await removeEmptyGroups([e.id]);
  if (removed.length) await reload();
  toast(`Joined back into ${home.e.name}${removedNote(removed)}`, { undo: async () => {
    await restore(before);
    await reload();
    toast('Split again, as it was');
  } });
}
