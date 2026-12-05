// Help: a short guide to how the app works (on the empty Overview, and Settings → Help), and
// "What's new" after an update. Add the newest release at the top of NEWS when something people
// will notice ships; its id is what's remembered as seen (settings.newsSeen).
import { showSheet, state, $, esc, saveSettings, sheet, closeSheet } from './core.js';

export const NEWS = [
  {
    id: '2026-12-goals-up', title: 'December 2026',
    items: [
      ['Savings goals', 'Save up for something: a target, a date, and progress from what you type, an account’s balance, or a payee group. Settings → Savings goals.'],
      ['This year vs last year', 'On the Overview chart, “vs last year” puts each month’s spending beside the same month a year before.'],
      ['Up Bank, one tap', 'Bank with Up? Connect once (Settings → Up Bank), then Refresh from Up instead of downloading statements.'],
      ['More banks', 'NAB, Westpac, ANZ, ING and Up statements are recognised. For any other, say which column is which, once.'],
      ['Where it goes, more ways', 'By payee, account or payment method, as well as category, payee group and tag.'],
      ['Balance now from your accounts', 'Tick “In Balance now” on the accounts to add up, and Until payday starts from their total.'],
      ['Archive', 'Archive a payee group or an account you’re done with: out of the lists, its payments still counted.'],
      ['Payments logged by hand', 'Give them a payee and an account too (open one on Transactions).'],
      ['Backup reminders', 'A reminder after 50 changes as well as after 30 days. Backups now keep your last imports, so Undo last import still works after a restore.'],
    ],
  },
];
export const latestNews = () => NEWS[0].id;

/** A fresh install has nothing new to hear about. */
export async function markNewsSeenIfNew() {
  if (!state.entries.length && state.settings.newsSeen !== latestNews()) {
    state.settings.newsSeen = latestNews();
    await saveSettings({ quiet: true });
  }
}
export const hasNews = () => state.entries.length > 0 && state.settings.newsSeen !== latestNews();

export async function dismissNews() {
  state.settings.newsSeen = latestNews();
  await saveSettings({ quiet: true });
}

/** The steps, as a list (the empty Overview and the Help sheet). */
export const GUIDE = [
  ['Add what comes in and goes out', 'Each bill, subscription, income or kind of spending is a payee group: tap + and give it an amount and how often.'],
  ['Or import a bank statement', 'Settings → Import bank statement (a CSV from your bank’s website). Payments are matched to your payee groups, and new ones get their own.'],
  ['See where you stand', 'The Overview shows this month, what’s due, budgets, goals and how things change over time. Tap a figure to see the payments behind it.'],
  ['Keep a backup', 'Everything stays on this device. Settings → Export backup saves a copy to iCloud Drive; you’re reminded now and then.'],
];
export const guideList = () => `<ol class="guide">${GUIDE.map(([t, s]) => `<li><strong>${esc(t)}</strong><span>${esc(s)}</span></li>`).join('')}</ol>`;

export function openHelp() {
  sheet.innerHTML = `
  <div id="help">
    <div class="sheet-head"><span></span><h2 tabindex="-1" autofocus>Help</h2>
      <button type="button" class="link strong" data-close>Done</button></div>
    <div class="sheet-body">
      <div class="group-title">How it works</div>
      <section class="card pad">${guideList()}</section>
      <div class="group-title">Good to know</div>
      <section class="card pad"><ul class="guide-tips">
        <li><strong>Payee group</strong>: one bill or kind of spending, however your bank writes it (Telstra BPAY and a Telstra card payment are both Telstra).</li>
        <li><strong>Amount varies</strong>: for bills like water; the estimate comes from what you’ve paid.</li>
        <li><strong>No set schedule</strong>: for spending paid whenever, like fuel or groceries.</li>
        <li><strong>Your share</strong>: for split bills, only your part counts.</li>
        <li>Most things you delete or move can be undone from the message that pops up.</li>
      </ul></section>
      <button type="button" class="btn" data-news>What’s new</button>
    </div>
  </div>`;
  $('#help').addEventListener('click', ev => {
    if (ev.target.closest('[data-close]')) closeSheet();
    else if (ev.target.closest('[data-news]')) openNews();
  });
  showSheet();
}

export function openNews() {
  sheet.innerHTML = `
  <div id="news">
    <div class="sheet-head"><span></span><h2 tabindex="-1" autofocus>What’s new</h2>
      <button type="button" class="link strong" data-close>Done</button></div>
    <div class="sheet-body">
      ${NEWS.map(n => `<div class="group-title">${esc(n.title)}</div>
        <section class="card list">${n.items.map(([t, s]) => `<div class="row static"><div class="row-main">
          <div class="row-title">${esc(t)}</div><div class="row-sub">${esc(s)}</div></div></div>`).join('')}</section>`).join('')}
    </div>
  </div>`;
  $('#news').addEventListener('click', ev => { if (ev.target.closest('[data-close]')) closeSheet(); });
  showSheet();
  dismissNews();
}
