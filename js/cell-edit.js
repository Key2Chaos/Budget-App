// Edit in place in the Payee groups table (on a computer): click a category, an amount or a group's
// tags, type, then Enter (or click away) to save, Esc to leave it. Each change has Undo.
import { db } from './db.js';
import * as C from './calc.js';
import { normalizeEntry, normalizeTags } from './schema.js';
import { state, esc, money, toast, canonicalLabel, categoryOptions, allTags } from './core.js';
import { snapshot, restore } from './groups.js';
import { reload } from './render.js';
import { panelBusyWith, refreshPanel } from './sheet-entry.js';

/** Can this group's amount be changed here? Only when the amount shown is the one you set (not an estimate from payments). */
export function amountEditable(e, today = C.todayISO()) {
  if (e.frequency === 'once') return !(e.payments || []).length;
  if (C.isEnded(e, today) || e.variable || C.isIrregular(e, today)) return false;
  return Math.abs(C.estimateOn(e, today) - C.priceOn(e, today)) < 0.005;
}

const fields = {
  category: {
    value: e => e.category || '',
    input: (e, v) => `<input class="cell-input" value="${esc(v)}" list="cellCats" aria-label="Category of ${esc(e.name)}" autocomplete="off">
      <datalist id="cellCats">${categoryOptions(e.type).map(o => `<option value="${esc(o)}">`).join('')}</datalist>`,
    apply: (e, text) => {
      const category = canonicalLabel(text, categoryOptions(e.type));
      return category === (e.category || '') ? null
        : { next: { ...e, category }, msg: category ? `${e.name}: category ${category}` : `${e.name}: no category` };
    },
  },
  amount: {
    value: e => String(C.priceOn(e, e.frequency === 'once' ? e.startDate : C.todayISO()) || ''),
    input: (e, v) => `<input class="cell-input num" value="${esc(v)}" inputmode="decimal" aria-label="Amount of ${esc(e.name)}${e.share < 100 ? ', the full bill' : ''}" autocomplete="off">`,
    apply: (e, text) => {
      const amount = C.parseAmount(text);
      if (!(amount >= 0)) return { error: 'That doesn’t look like an amount.' };
      return withAmount(e, Math.round(amount * 100) / 100);
    },
  },
  tags: {
    value: e => (e.tags || []).map(t => `#${t}`).join(' '),
    input: (e, v) => `<input class="cell-input" value="${esc(v)}" list="cellTags" aria-label="Tags of ${esc(e.name)}" placeholder="#tag #another" autocomplete="off" autocapitalize="none">
      <datalist id="cellTags">${allTags().map(t => `<option value="${esc(`${v ? `${v} ` : ''}#${t}`)}">`).join('')}</datalist>`,
    apply: (e, text) => {
      const tags = normalizeTags(text.split(/[\s,]+/));
      return tags.join() === (e.tags || []).join() ? null
        : { next: { ...e, tags }, msg: tags.length ? `${e.name}: ${tags.map(t => `#${t}`).join(' ')}` : `${e.name}: no tags` };
    },
  },
};

/**
 * A new amount for a group. A recurring one changes from today, like a price rise: earlier months
 * keep what they cost (to correct those, use the group's price history). If the current amount
 * only started today, that one changes. A one-off's amount just changes.
 */
function withAmount(e, amount, today = C.todayISO()) {
  const prices = C.sortedPrices(e);
  const once = e.frequency === 'once';
  const i = once ? 0 : prices.findLastIndex(p => p.from <= today);
  const cur = prices[Math.max(0, i)];
  if (cur.amount === amount) return null;
  const fix = once || cur.from >= today;
  const next = fix
    ? prices.map((p, k) => (k === Math.max(0, i) ? { ...p, amount } : p))
    : [...prices.slice(0, i + 1), { from: today, amount, frequency: cur.frequency }, ...prices.slice(i + 1)];
  const per = once ? '' : ` ${C.FREQ[cur.frequency].label.toLowerCase()}`;
  return { next: { ...e, prices: next, scheduleSetByYou: true },
    msg: `${e.name}: ${money(amount)}${per}${fix ? '' : ' from today'}` };
}

/** Turn a table cell into a text box for `field` of group `id`. */
export function startCellEdit(btn) {
  const { field, id } = btn.dataset;
  const e = state.entries.find(x => x.id === id);
  const f = fields[field];
  if (!e || !f) return;
  if (panelBusyWith(id)) { toast(`Save or cancel your changes to ${e.name} first`); return; }
  const td = btn.closest('td');
  const keep = td.innerHTML;
  const start = f.value(e);
  td.classList.add('editing');
  td.innerHTML = f.input(e, start);
  const input = td.querySelector('.cell-input');
  input.focus();
  input.select();
  let done = false;
  const cancel = () => { if (done) return; done = true; td.classList.remove('editing'); td.innerHTML = keep; td.querySelector('button')?.focus(); };
  const commit = async (leaving = false) => {
    if (done) return;
    if (input.value === start) return cancel();
    const r = f.apply(e, input.value);
    if (r?.error) { toast(r.error); if (leaving) cancel(); else input.focus(); return; }
    done = true;
    if (!r) { td.classList.remove('editing'); td.innerHTML = keep; return; }
    await saveChange(e, r);
  };
  input.addEventListener('keydown', ev => {
    if (ev.key === 'Enter') { ev.preventDefault(); commit(); }
    else if (ev.key === 'Escape') { ev.preventDefault(); ev.stopPropagation(); cancel(); }
  });
  input.addEventListener('blur', () => setTimeout(() => { if (!done && document.activeElement !== input) commit(true); }, 0));
}

async function saveChange(e, { next, msg }) {
  const before = snapshot([e.id]);
  await db.putEntry(normalizeEntry({ ...next, updatedAt: new Date().toISOString() }));
  await reload();
  refreshPanel(e.id);
  toast(msg, { undo: async () => {
    await restore(before);
    await reload();
    refreshPanel(e.id);
    toast(`${e.name} put back as it was`);
  } });
}
