// Settings → Up Bank: connect with a personal access token, refresh, or disconnect.
import { showSheet, $, esc, fmtDate, localDay, toast, sheet, closeSheet } from './core.js';
import { upToken, setUpToken, checkToken, lastUpRefresh } from './up.js';
import { refreshFromUp } from './importer.js';

export function openUp() {
  const token = upToken();
  const last = lastUpRefresh();
  sheet.innerHTML = `
  <div id="upSheet">
    <div class="sheet-head"><span></span><h2 tabindex="-1" autofocus>Up Bank</h2>
      <button type="button" class="link strong" data-close>Done</button></div>
    <div class="sheet-body">
      ${token ? `
        <section class="card list">
          <button type="button" class="row" data-up-refresh>
            <div class="row-main"><div class="row-title accent">Refresh from Up</div>
            <div class="row-sub">${last ? `Last refreshed ${esc(fmtDate(localDay(last)))}. Brings in what’s settled since.` : 'Brings in the last 12 months the first time.'}</div></div>
          </button>
          <button type="button" class="row" data-up-disconnect>
            <div class="row-main"><div class="row-title danger">Disconnect</div>
            <div class="row-sub">Forgets the token on this device. Transactions already imported stay.</div></div>
          </button>
        </section>
        <p class="fine pad-x">New transactions go through the same review as a statement file, so you can check them before they’re logged.</p>`
      : `
        <p class="fine manage-help">Bring in your Up transactions with one tap instead of downloading a statement. You need a
          <strong>personal access token</strong>: in the Up app, go to <strong>Data sharing → Personal access token</strong>, or visit
          <a href="https://api.up.com.au" target="_blank" rel="noopener">api.up.com.au</a>. Copy it, then paste it here.</p>
        <form id="upForm" class="card form" novalidate>
          <label class="field col"><span>Personal access token</span>
            <input name="token" type="password" autocomplete="off" autocapitalize="none" spellcheck="false" placeholder="up:yeah:…"></label>
        </form>
        <p class="form-error" id="upError" role="alert"></p>
        <button type="button" class="btn primary" data-up-connect>Connect</button>
        <p class="fine pad-x">The token lets this app read your Up accounts and transactions. It’s kept only in this browser on this
          device: it isn’t in backups, and it’s sent only to Up. Disconnect here, or revoke it in the Up app, at any time.</p>`}
    </div>
  </div>`;
  const root = $('#upSheet');
  root.addEventListener('click', async ev => {
    const t = ev.target;
    if (t.closest('[data-close]')) return closeSheet();
    if (t.closest('[data-up-disconnect]')) {
      setUpToken('');
      toast('Up disconnected');
      return openUp();
    }
    if (t.closest('[data-up-refresh]')) return refreshFromUp();
    if (t.closest('[data-up-connect]')) {
      const err = $('#upError');
      const value = $('#upForm').token.value.trim();
      if (!value) { err.textContent = 'Paste your personal access token first.'; return; }
      t.closest('[data-up-connect]').disabled = true;
      err.textContent = '';
      try {
        await checkToken(value);
      } catch (e) {
        err.textContent = e.message;
        t.closest('[data-up-connect]').disabled = false;
        return;
      }
      setUpToken(value);
      toast('Connected to Up');
      return refreshFromUp();
    }
  });
  root.addEventListener('submit', ev => ev.preventDefault());
  showSheet();
}
