// The Savings goals sheet (Settings → Savings goals, or Edit on the Overview's Goals card).
import * as C from './calc.js';
import * as M from './model.js';
import { goalStatus, normalizeGoals } from './goals.js';
import { showSheet, state, $, esc, uid, money, fmtDate, toast, saveSettings, sheet, closeSheet } from './core.js';
import { render } from './render.js';

let editing = null; // the goal being edited, or null for a new one

const SOURCES = [
  ['manual', 'Typed in', 'Update it here whenever you put money away'],
  ['account', 'An account', 'Its balance from your newest statement'],
  ['group', 'A payee group', 'What’s gone to it since the goal began, e.g. transfers to savings'],
];

/** Open the sheet, optionally editing one goal. */
export function manageGoals(id = null) { editing = id; openGoals(); }

function openGoals() {
  const goals = state.settings.goals || [];
  const g = editing ? goals.find(x => x.id === editing) : null;
  const source = g?.source || 'manual';
  const accounts = M.activeAccounts(state.settings);
  const groups = state.entries.filter(e => !e.archived).sort((a, b) => a.name.localeCompare(b.name));
  const today = C.todayISO();
  sheet.innerHTML = `
  <div id="goals">
    <div class="sheet-head"><span></span><h2 tabindex="-1" autofocus>Savings goals</h2>
      <button type="button" class="link strong" data-close>Done</button></div>
    <div class="sheet-body">
      <p class="fine manage-help">Something to save up for: a target, a date if there is one, and how much is saved so far. The Overview
        shows how far along each one is and what to put away a month to get there in time.</p>
      ${goals.length ? `<section class="card list">${goals.map(x => {
        const s = goalStatus(x, state.entries, state.settings, today);
        return `<div class="row static label-row">
          <div class="row-main"><div class="row-title">${esc(x.name)}</div>
            <div class="row-sub">${money(s.saved)} of ${money(x.target)}${x.date ? ` · by ${esc(fmtDate(x.date))}` : ''}</div></div>
          <button type="button" class="btn small" data-edit-goal="${x.id}">Edit</button>
          <button type="button" class="btn small danger" data-delete-goal="${x.id}" aria-label="Delete ${esc(x.name)}">Delete</button>
        </div>`;
      }).join('')}</section>` : ''}

      <div class="group-title">${g ? `Edit “${esc(g.name)}”` : 'Add a goal'}</div>
      <form id="goalForm" class="card form" novalidate>
        <label class="field"><span>Name</span>
          <input name="name" placeholder="e.g. Holiday, Emergency fund" value="${esc(g?.name || '')}" autocomplete="off" maxlength="60"></label>
        <label class="field"><span>Target</span>
          <input name="target" inputmode="decimal" placeholder="0.00" value="${g ? g.target.toFixed(2) : ''}"></label>
        <label class="field"><span>By</span>
          <input type="date" name="date" value="${esc(g?.date || '')}" aria-label="Date to reach it by (optional)"></label>
        <div class="field col"><span>Saved so far</span>
          <div class="seg small grow">${SOURCES.map(([v, l]) => `<label><input type="radio" name="source" value="${v}" ${source === v ? 'checked' : ''}><span>${l}</span></label>`).join('')}</div></div>
        <label class="field goal-src" data-src="manual"><span>Saved</span>
          <input name="saved" inputmode="decimal" placeholder="0.00" value="${g?.source === 'manual' && g.saved ? g.saved.toFixed(2) : ''}"></label>
        <label class="field goal-src" data-src="account"><span>Account</span>
          <select name="account">${accounts.length ? accounts.map(a => `<option value="${esc(a.key)}" ${g?.account === a.key ? 'selected' : ''}>${esc(a.name)}${a.balance ? ` · ${money(a.balance.amount)}` : ''}</option>`).join('')
            : '<option value="">No accounts yet — import a statement first</option>'}</select></label>
        <label class="field goal-src" data-src="group"><span>Payee group</span>
          <select name="groupId">${groups.map(e => `<option value="${esc(e.id)}" ${g?.groupId === e.id ? 'selected' : ''}>${esc(e.name)}</option>`).join('')}</select></label>
        <label class="field goal-src" data-src="group"><span>Counting from</span>
          <input type="date" name="from" value="${esc(g?.from || today)}"></label>
      </form>
      <p class="fine pad-x" id="goalSrcHelp"></p>
      <p class="form-error" id="goalError" role="alert"></p>
      <button type="button" class="btn primary" data-save-goal>${g ? 'Save goal' : 'Add goal'}</button>
      ${g ? '<button type="button" class="btn" data-cancel-edit>Cancel editing</button>' : ''}
    </div>
  </div>`;

  const root = $('#goals');
  const form = $('#goalForm');
  const sync = () => {
    const src = form.source.value;
    form.querySelectorAll('.goal-src').forEach(el => { el.hidden = el.dataset.src !== src; });
    $('#goalSrcHelp').textContent = SOURCES.find(([v]) => v === src)[2] + '.';
  };
  sync();
  form.addEventListener('change', ev => { if (ev.target.name === 'source') sync(); });
  form.addEventListener('submit', ev => ev.preventDefault());

  root.addEventListener('click', async ev => {
    const t = ev.target;
    if (t.closest('[data-close]')) { editing = null; return closeSheet(); }
    const ed = t.closest('[data-edit-goal]');
    if (ed) { editing = ed.dataset.editGoal; return openGoals(); }
    if (t.closest('[data-cancel-edit]')) { editing = null; return openGoals(); }
    const del = t.closest('[data-delete-goal]');
    if (del) {
      const x = goals.find(y => y.id === del.dataset.deleteGoal);
      if (!x) return;
      const at = goals.indexOf(x);
      state.settings.goals = goals.filter(y => y.id !== x.id);
      if (editing === x.id) editing = null;
      await saveSettings();
      openGoals();
      toast(`Goal “${x.name}” deleted`, { undo: async () => {
        const now = [...(state.settings.goals || [])];
        if (!now.some(y => y.id === x.id)) now.splice(Math.min(at, now.length), 0, x);
        state.settings.goals = now;
        await saveSettings();
        if ($('#goals')) openGoals(); else render();
        toast(`Goal “${x.name}” is back`);
      } });
      return;
    }
    if (t.closest('[data-save-goal]')) {
      const err = m => { $('#goalError').textContent = m; };
      const src = form.source.value;
      const target = C.parseAmount(form.target.value);
      const saved = form.saved.value.trim() ? C.parseAmount(form.saved.value) : 0;
      if (!form.name.value.trim()) return err('Please give the goal a name.');
      if (!(target > 0)) return err('Please enter a target.');
      if (src === 'manual' && !Number.isFinite(saved)) return err('“Saved” doesn’t look like an amount.');
      if (src === 'account' && !form.account.value) return err('Import a bank statement first, so there’s an account to choose.');
      if (src === 'group' && !form.groupId.value) return err('Please choose a payee group.');
      const [rec] = normalizeGoals([{ id: editing || uid(), name: form.name.value, target, date: form.date.value || null, source: src,
        saved: src === 'manual' ? saved : 0, account: form.account.value, groupId: form.groupId.value, from: form.from.value || today }]);
      state.settings.goals = editing ? goals.map(y => (y.id === editing ? rec : y)) : [...goals, rec];
      editing = null;
      await saveSettings();
      toast('Goal saved');
      openGoals();
    }
  });

  showSheet();
}
