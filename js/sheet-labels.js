// The Manage labels sheet: rename, merge or remove categories, payment methods and tags.
import { db } from './db.js';
import { normalizeTags, cleanTag, cleanLabel } from './schema.js';
import { LABELS, labelsOf, labelCounts, state, $, esc, toast, sheet, closeSheet } from './core.js';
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
      ${items.length ? `<section class="card list">${items.map(({ name, n }) => `
        <div class="row static label-row">
          <div class="row-main">
            <div class="row-title">${kind === 'tag' ? '#' : ''}${esc(name)}</div>
            <div class="row-sub">${n} payee group${n === 1 ? '' : 's'}</div>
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

  if (!sheet.open) { document.body.classList.add('modal-open'); sheet.showModal(); }
}

/** Replace (or with to === null, remove) a label on every entry that has it. Returns the count changed. */
export async function changeLabel(kind, from, to) {
  const lf = from.toLowerCase();
  const now = new Date().toISOString();
  const changed = [];
  for (const e of state.entries) {
    if (!labelsOf(kind, e).some(l => l.toLowerCase() === lf)) continue;
    const ne = kind === 'tag'
      ? { ...e, tags: normalizeTags(e.tags.map(t => (t.toLowerCase() === lf ? to : t)).filter(Boolean)) }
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
  const n = labelCounts(kind).find(x => x.name === name)?.n || 0;
  // What Undo puts back: the label on each group that had it, and the tag filter
  const lf = name.toLowerCase();
  const had = state.entries.filter(e => labelsOf(kind, e).some(l => l.toLowerCase() === lf))
    .map(e => ({ id: e.id, value: kind === 'tag' ? e.tags : e[meta.field] }));
  const tagsBefore = state.tags;
  await changeLabel(kind, name, null);
  state.tags = state.tags.filter(t => t.toLowerCase() !== lf);
  openManage(kind);
  toast(`${kind === 'tag' ? '#' : ''}${name} deleted · removed from ${n} payee group${n === 1 ? '' : 's'}`, { undo: async () => {
    const now = new Date().toISOString();
    const byId = new Map(state.entries.map(e => [e.id, e]));
    const back = had.filter(h => byId.has(h.id)).map(h => {
      const e = byId.get(h.id);
      // put the label back, keeping any other change made since
      const value = kind === 'tag' ? normalizeTags([...(e.tags || []), ...h.value]) : h.value;
      return { ...e, [kind === 'tag' ? 'tags' : meta.field]: value, updatedAt: now };
    });
    if (back.length) await db.putEntries(back);
    state.entries = await db.allEntries();
    state.tags = tagsBefore;
    if ($('#manage')) openManage(kind); else render();
    toast(`${kind === 'tag' ? '#' : ''}${name} is back`);
  } });
}
