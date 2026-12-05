// "Which column is which?" — for a bank statement the app doesn't recognise, or one it read wrongly.
// You pick the date, description and amount columns (or money out and money in), and the balance if
// there is one. The choice is remembered for files laid out the same way (settings.csvLayouts).
import * as Bank from './bank.js';
import { showSheet, state, $, esc, saveSettings, sheet } from './core.js';

const ROLES = [
  ['date', 'Date', true],
  ['desc', 'Description', true],
  ['amount', 'Amount', false],
  ['debit', 'Money out', false],
  ['credit', 'Money in', false],
  ['balance', 'Balance', false],
];

/** A remembered format for this file's layout, if you've chosen its columns before. */
export function savedFormat(rows) {
  const layouts = state.settings.csvLayouts || {};
  for (const hasHeader of [true, false]) {
    const c = layouts[Bank.layoutKey(rows, hasHeader)];
    if (c && !!c.hasHeader === hasHeader) {
      const fmt = Bank.customFormat(c);
      if (fmt) return fmt;
    }
  }
  return null;
}

/**
 * Ask which column is which. `current` is the format it was read with (if any), to start from.
 * Resolves with a format, or null if you cancel. Draws in the sheet, so a caller with something
 * else in the sheet redraws it afterwards.
 */
export function askColumns(fileName, rows, current = null) {
  return new Promise(resolve => {
    const cols = Math.max(...rows.slice(0, 20).map(r => r.length));
    let hasHeader = current ? !!current.hasHeader : Bank.firstRowIsHeader(rows);
    let split = current ? current.amount < 0 && (current.debit >= 0 || current.credit >= 0) : false;
    const pick = { date: -1, desc: -1, amount: -1, debit: -1, credit: -1, balance: -1, ...(current || {}) };
    const draw = () => {
      const head = hasHeader ? rows[0] : null;
      const body = rows.slice(hasHeader ? 1 : 0, (hasHeader ? 1 : 0) + 4);
      const name = i => (head?.[i] ? `${head[i]}` : `Column ${i + 1}`);
      const select = (role, label, required) => `<label class="field"><span>${label}</span>
        <select data-role="${role}" aria-label="${label} column">
          ${required ? '' : `<option value="-1" ${pick[role] < 0 ? 'selected' : ''}>${role === 'balance' ? 'None' : '—'}</option>`}
          ${required && pick[role] < 0 ? '<option value="-1" selected disabled>Choose…</option>' : ''}
          ${[...Array(cols).keys()].map(i => `<option value="${i}" ${pick[role] === i ? 'selected' : ''}>${esc(name(i))}${body[0]?.[i] ? ` — ${esc(body[0][i].slice(0, 24))}` : ''}</option>`).join('')}
        </select></label>`;
      sheet.innerHTML = `
      <div id="columns">
        <div class="sheet-head">
          <button type="button" class="link" data-cancel>Cancel</button>
          <h2 tabindex="-1" autofocus>Which column is which?</h2>
          <button type="button" class="link strong" data-ok>Continue</button>
        </div>
        <div class="sheet-body">
          <p class="fine manage-help"><strong>${esc(fileName)}</strong> isn’t laid out like a statement the app knows. Say which column
            holds what, and files laid out the same way are read like this from now on.</p>
          <div class="card col-preview"><table>
            ${head ? `<thead><tr>${[...Array(cols).keys()].map(i => `<th>${esc(name(i))}</th>`).join('')}</tr></thead>` : ''}
            <tbody>${body.map(r => `<tr>${[...Array(cols).keys()].map(i => `<td>${esc(r[i] ?? '')}</td>`).join('')}</tr>`).join('')}</tbody>
          </table></div>
          <section class="card form">
            <label class="field toggle"><span>The first row is column names</span>
              <input type="checkbox" data-header ${hasHeader ? 'checked' : ''}></label>
            ${select('date', 'Date', true)}
            ${select('desc', 'Description', true)}
            <label class="field toggle"><span>Money out and money in are in separate columns</span>
              <input type="checkbox" data-split ${split ? 'checked' : ''}></label>
            ${split ? select('debit', 'Money out', false) + select('credit', 'Money in', false) : select('amount', 'Amount', false)}
            ${select('balance', 'Balance', false)}
          </section>
          <p class="form-error" id="colError" role="alert"></p>
        </div>
      </div>`;
      const root = $('#columns');
      root.addEventListener('change', ev => {
        const t = ev.target;
        if (t.dataset.role) pick[t.dataset.role] = Number(t.value);
        else if (t.matches('[data-header]')) { hasHeader = t.checked; draw(); }
        else if (t.matches('[data-split]')) {
          split = t.checked;
          if (split) pick.amount = -1; else pick.debit = pick.credit = -1;
          draw();
        }
      });
      root.addEventListener('click', async ev => {
        if (ev.target.closest('[data-cancel]')) return resolve(null);
        if (!ev.target.closest('[data-ok]')) return;
        const choice = { hasHeader, ...Object.fromEntries(ROLES.map(([r]) => [r, pick[r]])) };
        if (split) choice.amount = -1; else choice.debit = choice.credit = -1;
        const fmt = Bank.customFormat(choice);
        const err = $('#colError');
        if (!fmt) {
          err.textContent = choice.date >= 0 && choice.date === choice.desc ? 'The date and the description need different columns.'
            : 'Choose the date, the description, and the amount (or money out and money in).';
          return;
        }
        if (!Bank.toTransactions(rows, fmt, 'DMY').length && !Bank.toTransactions(rows, fmt, 'MDY').length) {
          err.textContent = 'No transactions could be read with these columns. Check the date and amount columns.';
          return;
        }
        // Remembered for files laid out the same way (newest 50 layouts)
        const layouts = Object.entries(state.settings.csvLayouts || {}).filter(([k]) => k !== Bank.layoutKey(rows, hasHeader));
        state.settings.csvLayouts = Object.fromEntries([...layouts, [Bank.layoutKey(rows, hasHeader), choice]].slice(-50));
        await saveSettings();
        resolve(fmt);
      });
    };
    draw();
    showSheet();
    sheet.addEventListener('close', () => resolve(null), { once: true }); // Esc
  });
}
