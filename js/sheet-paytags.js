// Tags on single payments, for the payments ticked on the Transactions tab. A payment's tags are its
// payee group's plus its own; this sheet adds and takes off its own. Undo puts them back.
import { db } from './db.js';
import * as C from './calc.js';
import { normalizeEntry, normalizeTags, cleanTag } from './schema.js';
import { showSheet, STARTER_TAGS, state, $, esc, toast, allTags, hasTag, sheet, closeSheet } from './core.js';
import { snapshot, restore } from './groups.js';
import { reload } from './render.js';

const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;

/** list: [{ p, e }], each a payment and the payee group it's in. */
export function openPaymentTags(list) {
  const n = list.length;
  // How many of the payments have a tag already: on their own, or from their payee group
  const count = t => list.reduce((c, { p, e }) => (hasTag(e, t) ? { ...c, group: c.group + 1 }
    : C.ownTags(p, e).includes(t) ? { ...c, own: c.own + 1 } : c), { own: 0, group: 0 });
  const onThese = normalizeTags(list.flatMap(({ p, e }) => C.paymentTags(p, e)));
  const inUse = allTags();
  let names = normalizeTags([...onThese, ...inUse, ...STARTER_TAGS.filter(t => !inUse.includes(t))]);
  const want = new Map(); // tag → true (on all of them) | false (on none); not there = leave as it is

  const row = t => {
    const { own, group } = count(t);
    const has = own + group;
    const fixed = group === n; // on every one's payee group: change it there
    const on = want.has(t) ? want.get(t) : has === n;
    const mixed = !want.has(t) && has > 0 && has < n;
    const sub = fixed ? 'On the payee group' + (n === 1 ? '' : 's')
      : [has && has < n ? `On ${has} of ${n}` : '', group ? `${group} from the payee group, which stays` : ''].filter(Boolean).join(' · ');
    return `<label class="row static tag-pick">
      <input type="checkbox" data-tag="${esc(t)}" ${on || fixed ? 'checked' : ''} ${fixed ? 'disabled' : ''} ${mixed ? 'data-mixed' : ''}>
      <span class="row-main"><span class="row-title">#${esc(t)}</span>${sub ? `<span class="row-sub">${esc(sub)}</span>` : ''}</span>
    </label>`;
  };

  sheet.innerHTML = `
  <form id="payTags" novalidate>
    <div class="sheet-head">
      <button type="button" class="link" data-close>Cancel</button>
      <h2 tabindex="-1" autofocus>Tag ${plural(n, 'payment')}</h2>
      <button type="submit" class="link strong">Save</button>
    </div>
    <div class="sheet-body">
      <p class="fine manage-help">These tags go on ${n === 1 ? 'this payment' : 'these payments'} only, e.g. #holiday on one shop.
        To tag every payment to a payee, tag its payee group instead.</p>
      <section class="card form">
        <div class="tag-edit">
          <input id="payTagNew" placeholder="New tag…" autocomplete="off" autocapitalize="none" enterkeyhint="done" aria-label="New tag">
          <button type="button" class="btn small" data-add-tag>Add</button>
        </div>
      </section>
      <section class="card list" id="payTagList"></section>
    </div>
  </form>`;
  const form = $('#payTags');
  const draw = () => {
    $('#payTagList', form).innerHTML = names.map(row).join('');
    for (const b of form.querySelectorAll('[data-mixed]')) b.indeterminate = true;
  };
  const addNew = () => {
    const input = $('#payTagNew', form);
    const t = cleanTag(input.value);
    input.value = '';
    if (!t) return;
    names = normalizeTags([t, ...names]);
    want.set(t, true);
    draw();
  };
  draw();

  form.addEventListener('change', ev => {
    const t = ev.target.dataset?.tag;
    if (t) want.set(t, ev.target.checked);
  });
  form.addEventListener('keydown', ev => {
    if (ev.target.id === 'payTagNew' && ev.key === 'Enter') { ev.preventDefault(); addNew(); }
  });
  form.addEventListener('click', ev => {
    if (ev.target.closest('[data-close]')) closeSheet();
    else if (ev.target.closest('[data-add-tag]')) addNew();
  });
  form.addEventListener('submit', async ev => {
    ev.preventDefault();
    if ($('#payTagNew', form).value.trim()) addNew();
    await saveTags(list, want);
  });

  showSheet();
}

/** Put the chosen tags on the payments, or take them off (their own only), with Undo. */
async function saveTags(list, want) {
  const add = [...want].filter(([, on]) => on).map(([t]) => t);
  const drop = [...want].filter(([, on]) => !on).map(([t]) => t);
  const byGroup = new Map();
  for (const { p, e } of list) byGroup.set(e.id, [...(byGroup.get(e.id) || []), p.id]);
  const before = snapshot([...byGroup.keys()]);
  const now = new Date().toISOString();
  const changed = [];
  let added = 0, dropped = 0;
  for (const [id, payIds] of byGroup) {
    const e = state.entries.find(x => x.id === id);
    if (!e) continue;
    let touched = false;
    const payments = (e.payments || []).map(p => {
      if (!payIds.includes(p.id)) return p;
      const own = p.tags || [];
      const next = normalizeTags([...own.filter(t => !drop.includes(t)), ...add.filter(t => !hasTag(e, t))]);
      added += add.filter(t => !hasTag(e, t) && !own.includes(t)).length ? 1 : 0;
      dropped += own.some(t => drop.includes(t)) ? 1 : 0;
      if (next.join() === own.join()) return p;
      touched = true;
      const { tags, ...rest } = p;
      return next.length ? { ...rest, tags: next } : rest;
    });
    if (touched) changed.push(normalizeEntry({ ...e, payments, updatedAt: now }));
  }
  closeSheet();
  if (!changed.length) return;
  await db.putEntries(changed);
  await reload();
  const words = [
    add.length && added ? `${add.map(t => '#' + t).join(' ')} on ${plural(added, 'payment')}` : '',
    drop.length && dropped ? `${drop.map(t => '#' + t).join(' ')} off ${plural(dropped, 'payment')}` : '',
  ].filter(Boolean).join(' · ');
  toast(words || 'Tags saved', { undo: async () => {
    await restore(before);
    await reload();
    toast('Tags put back as they were');
  } });
}
