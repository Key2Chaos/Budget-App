// Drawing the current tab, and reloading entries from storage.
import { db } from './db.js';
import * as C from './calc.js';
import { TITLES, state, $, sheet, panelOpen } from './core.js';
import { renderOverview } from './view-overview.js';
import { renderEntries } from './view-entries.js';
import { renderSettings } from './view-settings.js';
import { renderTransactions } from './view-transactions.js';
import { renderPayeesPage } from './view-payees.js';
import { renderAccountsPage } from './view-accounts.js';

export async function reload() { state.entries = await db.allEntries(); render(); }

export function render() {
  // The side panel goes with the Payee groups table; other pages get the whole width
  if (panelOpen() && state.tab !== 'entries') sheet.close();
  C.setImportedUntil(state.entries); // how far the bank imports go, for "looks like it stopped"
  $('#title').textContent = TITLES[state.tab];
  document.querySelectorAll('.tabbar button').forEach(b => b.classList.toggle('active', b.dataset.tab === state.tab));
  if (state.tab === 'overview') renderOverview();
  else if (state.tab === 'entries') renderEntries();
  else if (state.tab === 'txns') renderTransactions();
  else if (state.tab === 'payees') renderPayeesPage();
  else if (state.tab === 'accounts') renderAccountsPage();
  else renderSettings();
}

sheet.addEventListener('close', () => {
  // The close event comes a moment after the sheet shuts. If another sheet opened in between
  // (say ? straight after Esc), leave that one alone.
  if (!sheet.open) {
    document.body.classList.remove('modal-open', 'panel-open');
    sheet.classList.remove('panel');
    delete sheet.dataset.mode;
    delete sheet.dataset.entry;
    sheet.innerHTML = ''; // don't leave a hidden copy of the last sheet in the page
  }
  render(); // labels may have changed while the sheet was open
});
