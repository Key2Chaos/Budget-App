// The Manage labels sheet: rename, merge or remove categories, payment methods and tags.
import { db } from './db.js';
import { normalizeTags, cleanTag, cleanLabel } from './schema.js';
import { showSheet, LABELS, labelsOf, labelCounts, state, $, esc, toast, sheet, closeSheet } from './core.js';
import { render } from './render.js';

export let manageKind = 'category';

export function openManage(kind = manageKind) {
  manageKind = kind;
  const meta = LABELS[kind];
  const items = labelCounts(kind);
  const unlabelled = kind === 'tag'
    ? state.entries.filter(e => !e.tags?.length).length
    : state.entries.filter(e => !e[meta.field]).length;

  sheet.innerHTML = `
  <div id="manage">
    <div class="sheet-head">
      <span></span>
      <h2 tabindex="-1" autofocus>Manage labels</h2>
      <button type="button" class="link strong" data-close>Done</button>
    </div>
    <div class="sheet-body">
      <div class="seg">
        ${Object.entries(LABELS).map(([k, m]) =>
          `<button type="button" data-kind="${k}" class="${k === kind ? 'on' : ''}">${m.title}</button>`).join('')}
      </div>
      <p class="fine manage-help">Renaming to a name that already exists <strong>merges</strong> them.
        Deleting only removes the ${meta.noun} — the entries stay.</p>
      ${items.length ? `<section class="card list">${items.map(({ name, n, pays }) => `
        <div class="row static label-row">
          <div class="row-main">
            <div class="row-title">${kind === 'tag' ? '#' : ''}${esc(name)}</div>
            <div class="row-sub">${[n || !pays ? `${n} payee group${n === 1 ? '' : 's'}` : '', pays ? `${pays} payment${pays === 1 ? '' : 's'}` : ''].filter(Boolean).join(' · ')}</div>
          </div>
          <button type="button" class="btn small" data-rename="${esc(name)}">Rename</button>
          <button type="button" class="btn small danger" data-remove="${esc(name)}">Delete</button>
        </div>`).join('')}</section>`
      : `<p class="empty-small">No ${meta.title.toLowerCase()} in use yet.</p>`}
      ${unlabelled ? `<p class="fine pad-x">${unlabelled} payee group${unlabelled === 1 ? ' has' : 's have'} no ${meta.noun}.</p>` : ''}
    </div>
  </div>`;

  const root = $('#manage');
  root.addEventListener('click', async ev => {
    const t = ev.target;
    if (t.closest('[data-close]')) return closeSheet();
    const k = t.closest('[data-kind]');
    if (k) return openManage(k.dataset.kind);
    const ren = t.closest('[data-rename]');
    const rem = t.closest('[data-remove]');
    if (ren) await renameLabel(kind, ren.dataset.rename);
    else if (rem) await removeLabel(kind, rem.dataset.remove);
  });

  showSheet();
}

/** Swap a tag in a list for another (or with to === null, take it out). */
const swapTag = (list, lf, to) => normalizeTags(list.map(t => (t.toLowerCase() === lf ? to : t)).filter(Boolean));
const hasLabel = (list, lf) => list.some(l => l.toLowerCase() === lf);

/**
 * Replace (or with to === null, remove) a label on every entry that has it, and for tags, on every
 * payment tagged with it on its own. Returns the count of entries changed.
 */
export async function changeLabel(kind, from, to) {
  const lf = from.toLowerCase();
  const now = new Date().toISOString();
  const changed = [];
  for (const e of state.entries) {
    const onGroup = hasLabel(labelsOf(kind, e), lf);
    const onPays = kind === 'tag' && (e.payments || []).some(p => hasLabel(p.tags || [], lf));
    if (!onGroup && !onPays) continue;
    const ne = kind === 'tag'
      ? { ...e, tags: swapTag(e.tags || [], lf, to), payments: (e.payments || []).map(p => {
        if (!hasLabel(p.tags || [], lf)) return p;
        const { tags, ...rest } = p;
        const next = swapTag(tags, lf, to);
        return next.length ? { ...rest, tags: next } : rest;
      }) }
      : { ...e, [LABELS[kind].field]: to || '' };
    ne.updatedAt = now;
    changed.push(ne);
  }
  if (changed.length) await db.putEntries(changed);
  state.entries = await db.allEntries();
  return changed.length;
}

export async function renameLabel(kind, from) {
  const meta = LABELS[kind];
  const input = prompt(`Rename the ${meta.noun} “${from}” to:`, from);
  if (input == null) return;
  let to = kind === 'tag' ? cleanTag(input) : cleanLabel(input).slice(0, 40);
  if (!to || to === from) return;
  const existing = labelCounts(kind).find(x => x.name.toLowerCase() === to.toLowerCase() && x.name.toLowerCase() !== from.toLowerCase());
  if (existing) {
    if (!confirm(`“${existing.name}” already exists. Merge “${from}” into it?`)) return;
    to = existing.name;
  }
  const n = await changeLabel(kind, from, to);
  toast(existing ? `Merged into “${to}” (${n})` : `Renamed (${n})`);
  openManage(kind);
}

export async function removeLabel(kind, name) {
  const meta = LABELS[kind];
  const { n = 0, pays = 0 } = labelCounts(kind).find(x => x.name === name) || {};
  // What Undo puts back: the label on each group that had it, the payments tagged with it, and the tag filter
  const lf = name.toLowerCase();
  const had = state.entries.filter(e => hasLabel(labelsOf(kind, e), lf))
    .map(e => ({ id: e.id, value: kind === 'tag' ? e.tags : e[meta.field] }));
  const hadPays = kind === 'tag' ? state.entries.flatMap(e => (e.payments || [])
    .filter(p => hasLabel(p.tags || [], lf)).map(p => ({ id: e.id, payId: p.id, tags: p.tags }))) : [];
  const tagsBefore = state.tags;
  await changeLabel(kind, name, null);
  state.tags = state.tags.filter(t => t.toLowerCase() !== lf);
  openManage(kind);
  const where = [n || !pays ? `${n} payee group${n === 1 ? '' : 's'}` : '', pays ? `${pays} payment${pays === 1 ? '' : 's'}` : ''].filter(Boolean).join(' and ');
  toast(`${kind === 'tag' ? '#' : ''}${name} deleted · removed from ${where}`, { undo: async () => {
    const now = new Date().toISOString();
    const byId = new Map(state.entries.map(e => [e.id, e]));
    // put the label back, keeping any other change made since
    for (const h of had) {
      const e = byId.get(h.id);
      if (!e) continue;
      const value = kind === 'tag' ? normalizeTags([...(e.tags || []), ...h.value]) : h.value;
      byId.set(e.id, { ...e, [kind === 'tag' ? 'tags' : meta.field]: value, updatedAt: now });
    }
    for (const h of hadPays) {
      const e = byId.get(h.id);
      if (!e) continue;
      byId.set(e.id, { ...e, updatedAt: now, payments: (e.payments || []).map(p => (p.id === h.payId
        ? { ...p, tags: normalizeTags([...(p.tags || []), ...h.tags]) } : p)) });
    }
    const touched = new Set([...had, ...hadPays].map(h => h.id));
    const back = [...byId.values()].filter(e => touched.has(e.id));
    if (back.length) await db.putEntries(back);
    state.entries = await db.allEntries();
    state.tags = tagsBefore;
    if ($('#manage')) openManage(kind); else render();
    toast(`${kind === 'tag' ? '#' : ''}${name} is back`);
  } });
}
