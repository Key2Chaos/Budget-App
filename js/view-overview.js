// The Overview tab: totals, chart, upcoming payments, where it goes, budgets, until payday.
import * as C from './calc.js';
import * as Bank from './bank.js';
import { buildChart, attachChart } from './chart.js';
import * as R from './reports.js';
import * as M from './model.js';
import { goalStatus } from './goals.js';
import { NEWS, hasNews, guideList } from './help.js';
import { backupDue, BACKUP_CHANGES, localDay, FORECAST_MONTHS, state, $, esc, money, dueAmount, signed, compactMoney, monthShort, monthLong, monthYear, dayShort, fmtDate, relDays, tagFiltered, tagBar, view, wideScreen } from './core.js';
import { accountName } from './importer.js';
import { accountOfPayment } from './sheet-entry.js';

export let chartCtl = null;
export let chartData = [];

export function renderOverview() {
  if (!state.entries.length) {
    view.innerHTML = `
      <div class="empty">
        <div class="empty-icon" aria-hidden="true">
          <svg viewBox="0 0 24 24"><path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/></svg>
        </div>
        <h2>Track what comes in and goes out</h2>
        <p>Add your bills, subscriptions, contracts and income. You'll see your monthly budget and how it changes over time.</p>
        <button class="btn primary" data-action="add">Add your first payee group</button>
        <button class="btn" data-action="sample">Try it with sample data</button>
      </div>
      <div class="group-title">How it works</div>
      <section class="card pad">${guideList()}</section>`;
    return;
  }

  const now = new Date();
  const today = C.todayISO();
  const entries = tagFiltered();
  const due = backupDue(today);
  const backupBanner = due ? `<button class="banner" data-action="go-settings">
      <strong>Back up your data</strong><span>${due.days === null ? 'Your budget lives only on this device. Save a copy to iCloud Drive.'
        : `${due.changes >= BACKUP_CHANGES ? `${due.changes} changes` : `${due.days} days`} since your last backup. Save a copy to iCloud Drive.`}</span></button>` : '';

  const newsBanner = hasNews() ? `<div class="news-banner">
      <button type="button" class="news-open" data-action="open-news"><strong>What’s new</strong><span>${esc(NEWS[0].items.slice(0, 3).map(([t]) => t).join(' · '))} and more</span></button>
      <button type="button" class="icon-btn small news-x" data-action="dismiss-news" aria-label="Dismiss what’s new">×</button>
    </div>` : '';
  if (!entries.length) {
    view.innerHTML = `${newsBanner}${backupBanner}${tagBar()}<p class="empty-small">Nothing has all of these tags.</p>`;
    return;
  }
  const cur = C.monthTotals(entries, now.getFullYear(), now.getMonth());
  const yearly = state.settings.period === 'year'; // a year at today's rates
  const lastYear = state.settings.period === 'last12'; // what the last 12 full months came to
  const per = yearly || lastYear ? '/yr' : '/mo';
  const k = yearly || lastYear ? 12 : 1; // multiplier for per-month figures
  const yr = yearly ? R.annualTotals(entries, today) : R.lastYearTotals(entries, now);
  const months12 = R.lastTwelveMonths(now);
  const lastYearLabel = `${monthYear.format(new Date(months12[0].y, months12[0].m, 1))} – ${monthYear.format(new Date(months12[11].y, months12[11].m, 1))}`;
  const filtered = state.tags.length > 0;

  // Chart range
  let past = state.range;
  if (state.range === 'all') {
    const first = entries.reduce((m, e) => (e.startDate < m ? e.startDate : m), today);
    const f = C.parse(first);
    past = Math.max(2, (now.getFullYear() - f.getFullYear()) * 12 + now.getMonth() - f.getMonth() + 1);
  }
  const start = new Date(now.getFullYear(), now.getMonth() - past + 1, 1);
  chartData = C.series(entries, start.getFullYear(), start.getMonth(), past + FORECAST_MONTHS);
  const currentIdx = past - 1;
  // "vs last year": each month's spending beside the same month a year earlier
  const compare = state.chartMode === 'compare';
  const yoy = R.yearOnYear(entries, start.getFullYear(), start.getMonth(), chartData.length);
  chartData.forEach((d, i) => { d.prev = yoy[i].before; });
  if (state.sel == null || state.sel >= chartData.length) state.sel = currentIdx;

  chartCtl = buildChart(chartData, {
    currentIdx,
    keys: compare ? ['prev', 'expense'] : ['income', 'expense'],
    label: compare ? 'Spending by month, and the same month a year earlier' : undefined,
    wide: wideScreen.matches,
    axisFmt: compactMoney,
    monthFmt: d => (d.m === 0 ? String(d.y) : monthShort.format(new Date(d.y, d.m, 1))),
  });

  // Insight: change since start of range
  const first = chartData[0], last = chartData[currentIdx];
  const insight = [];
  const change = (label, a, b, goodUp) => {
    const diff = b - a;
    if (Math.abs(diff) < 0.005) return `<li>${label} unchanged since ${monthYear.format(new Date(first.y, first.m, 1))}</li>`;
    const p = a > 0 ? (diff / a) * 100 : null;
    const pct = p === null ? '' : Math.abs(p) < 1 ? ' (<1%)' : ` (${p > 0 ? '+' : ''}${Math.round(p)}%)`;
    const good = goodUp ? diff > 0 : diff < 0;
    return `<li><span class="${good ? 'pos' : 'neg'}">${label} ${diff > 0 ? 'up' : 'down'} ${money(Math.abs(diff))}/mo${pct}</span> since ${monthYear.format(new Date(first.y, first.m, 1))}</li>`;
  };
  if (currentIdx > 0) {
    insight.push(change('Spending', first.expense, last.expense, false));
    insight.push(change('Income', first.income, last.income, true));
  }

  // Biggest changes over the same period as the chart
  const sinceISO = C.iso(C.addMonths(now, -(past - 1)));
  const changes = currentIdx > 0 ? R.biggestChanges(entries, sinceISO, today, 6) : [];

  // Budgets (this month, all entries) and until-payday — hidden while a tag filter is on
  const budgets = filtered ? [] : (state.settings.budgets || [])
    .map(b => R.budgetStatus(state.entries, b, now.getFullYear(), now.getMonth()))
    .sort((a, b) => b.pct - a.pct);
  const pd = filtered ? null : R.untilPayday(state.entries, today, state.settings.paydayId);
  const goals = filtered ? [] : (state.settings.goals || []).map(g => ({ g, s: goalStatus(g, state.entries, state.settings, today) }));

  // Manual payments to make (overdue + next 14 days)
  const pay = C.toPay(entries, today);

  // Groups whose bank payments say something's changed: stopped coming, or on a schedule after all
  const checks = [
    ...entries.filter(e => !e.partOf && !e.archived && C.looksStopped(e, today)).map(e => ({ e, stopped: C.stoppedAfter(e, today) })),
    ...entries.filter(e => !e.partOf && !e.archived).map(e => ({ e, schedule: Bank.suggestSchedule(e, today) })).filter(x => x.schedule),
  ];

  // Upcoming automatic payments (next 14 days) — manual ones are in "To pay" above
  const horizon = C.addDaysISO(today, 14);
  const upcoming = entries
    .filter(e => !e.manual && !e.partOf)
    .map(e => ({ e, due: C.nextPaymentDue(e, today) }))
    .filter(x => x.due && x.due <= horizon)
    .sort((a, b) => a.due.localeCompare(b.due))
    .slice(0, 6);

  // Bills not paid monthly: what to put aside for them, and the big ones coming up
  const aside = R.setAside(entries, today);
  const asideRow = b => `
        <button class="row" data-action="edit" data-id="${b.e.id}">
          <div class="row-main">
            <div class="row-title">${esc(b.e.name)}</div>
            <div class="row-sub">${b.once ? 'One-off' : esc(C.FREQ[C.freqOn(b.e, today)].label)} · ${fmtDate(b.due)} · ${relDays(C.daysBetween(today, b.due))}</div>
            ${b.once ? '' : `<div class="bar" aria-hidden="true"><span style="width:${Math.round((100 * b.byNow) / b.amount)}%"></span></div>`}
          </div>
          <div class="row-amt out">−${money(b.amount)}${b.once ? '' : `<small>${money(b.byNow)} by now</small>`}</div>
        </button>`;
  const later = aside.bills.filter(b => !aside.soon.includes(b));

  // Contracts: notice deadline (if set) or end date coming up, or recently out of contract
  const contracts = entries
    .filter(e => e.contractEnd && e.frequency !== 'once' && !(e.endDate && e.endDate < today))
    .map(e => {
      const notice = C.noticeBy(e);
      const endDays = C.daysBetween(today, e.contractEnd);
      const noticeDays = notice ? C.daysBetween(today, notice) : null;
      // count down to the notice deadline while it's still ahead, otherwise to the end date
      const days = noticeDays !== null && noticeDays >= 0 ? noticeDays : endDays;
      return { e, notice, noticeDays, endDays, days };
    })
    .filter(x => x.days <= 60 && (x.endDays >= 0 || (!x.e.endsAtExpiry && x.endDays >= -60)))
    .sort((a, b) => a.days - b.days);

  // Breakdown of this month's expenses, by category, tag or group
  const byTag = state.breakdown === 'tag';
  const byGroup = state.breakdown === 'group';
  // By payee, account or method: each group's amount shared out by its payments (see R.splitByPayments)
  const byPays = ['payee', 'account', 'method'].includes(state.breakdown) ? state.breakdown : null;
  const cats = {};
  const groupIds = {}; // breakdown by payee group: name → the group's id, to open its transactions
  // month: what this calendar month costs (incl. one-offs); year: 12 × today's monthly rate;
  // last 12 months: what each of those months came to
  const amountOf = e => (yearly ? 12 * R.monthlyAt(e, today) : lastYear ? R.lastYearAmount(e, now) : C.monthAmount(e, now.getFullYear(), now.getMonth()));
  const add = (k, v) => { if (v > 0.005) cats[k] = (cats[k] || 0) + v; };
  const NO_ACCOUNT = 'No account recorded', NOT_SET = 'Method not set';
  const payLabels = {
    payee: { keyOf: (p, e) => (p.payee ? M.keyTitle(state.settings, p.payee) : e.name), fallbackOf: e => e.name },
    account: { keyOf: (p, e) => { const a = accountOfPayment(p, e); return !a ? 'By hand' : a === 'unknown' ? NO_ACCOUNT : accountName(a); }, fallbackOf: () => NO_ACCOUNT },
    method: { keyOf: (p, e) => p.method || e.method || NOT_SET, fallbackOf: e => e.method || NOT_SET },
  };
  if (byPays) {
    const span = yearly || lastYear
      ? { from: C.iso(new Date(months12[0].y, months12[0].m, 1)), to: C.iso(new Date(months12[11].y, months12[11].m + 1, 0)) }
      : { from: C.iso(new Date(now.getFullYear(), now.getMonth(), 1)), to: C.iso(new Date(now.getFullYear(), now.getMonth() + 1, 0)) };
    for (const [k2, v] of R.splitByPayments(entries, { amountOf, ...payLabels[byPays], ...span })) cats[k2] = v;
  }
  for (const e of byPays ? [] : entries) {
    if (e.type !== 'expense') continue;
    const v = amountOf(e);
    if (!byTag) {
      if (v <= 0) continue;
      const k = byGroup ? e.name : e.category || 'Other';
      add(k, v);
      if (byGroup) groupIds[e.name] ||= e.id;
      continue;
    }
    // By tag: the group's tags get all of it; a payment's own tags get just that payment
    for (const t of e.tags || []) add('#' + t, v);
    const own = new Map(); // tag → its payments
    for (const p of e.payments || []) for (const t of C.ownTags(p, e)) own.set(t, [...(own.get(t) || []), p]);
    for (const [t, pays] of own) add('#' + t, amountOf(C.paymentsPart(e, pays)));
    if (!e.tags?.length) {
      const tagged = (e.payments || []).filter(p => C.ownTags(p, e).length);
      add('Untagged', v - (tagged.length ? amountOf(C.paymentsPart(e, tagged)) : 0));
    }
  }
  const allCats = Object.entries(cats).sort((a, b) => b[1] - a[1]);
  // By group or payee there can be dozens: the biggest 12, and the rest together
  const many = { group: 'payee groups', payee: 'payees', account: 'accounts', method: 'methods' }[state.breakdown];
  const catList = many && allCats.length > 13
    ? [...allCats.slice(0, 12), [`${allCats.length - 12} other ${many}`, allCats.slice(12).reduce((n, x) => n + x[1], 0)]]
    : allCats;
  const catMax = catList.length ? catList[0][1] : 1;
  // Clicking a figure opens the Transactions tab filtered to match (see drillDown in view-transactions.js)
  const drillPeriod = yearly || lastYear ? '12m' : 'month';
  const periodWords = yearly || lastYear ? lastYearLabel : monthLong.format(now);
  const drillNote = yearly ? 'The Overview shows a year at today’s rates; these are the last 12 full months.' : '';
  const drill = ({ kind, value, label, amount, period = drillPeriod, type = 'all', note = drillNote }) =>
    `data-action="drill" data-kind="${kind}" data-value="${esc(value)}" data-period="${period}" data-type="${type}"
      data-label="${esc(label)}" data-amount="${amount ?? ''}" data-note="${esc(note)}" title="See these payments"`;
  const filterNote = state.tags.length ? `<p class="fine">Showing only payee groups and payments tagged ${state.tags.map(t => '#' + esc(t)).join(' + ')}.</p>` : '';

  view.innerHTML = `
    ${newsBanner}
    ${backupBanner}
    ${tagBar()}
    ${filterNote}
    <div class="ov-cols">

    ${pay.length ? `<section class="card" data-col="side">
      <div class="card-head"><h3>To pay</h3><span class="muted">${pay.filter(x => x.overdue).length ? `${pay.filter(x => x.overdue).length} overdue` : 'manual payments'}</span></div>
      <div class="list">${pay.map(({ e, due, overdue }) => `
        <div class="row pay-item">
          <button class="row-main plain" data-action="edit" data-id="${e.id}">
            <div class="row-title">${esc(e.name)}</div>
            <div class="row-sub ${overdue ? 'neg' : ''}">${overdue ? 'Overdue · was due ' : 'Due '}${fmtDate(due)} · ${relDays(C.daysBetween(today, due))}</div>
          </button>
          <div class="row-amt ${e.type === 'income' ? 'pos' : 'out'}">${signed(e, dueAmount(e, due))}</div>
          <div class="pay-btns">
            <button class="btn small" data-action="mark-paid" data-id="${e.id}" data-due="${due}">${e.type === 'income' ? 'Received' : 'Mark paid'}</button>
            <button class="btn small" data-action="skip-due" data-id="${e.id}" data-due="${due}" aria-label="Skip ${esc(e.name)} due ${esc(fmtDate(due))}">Skip</button>
          </div>
        </div>`).join('')}
      </div></section>` : ''}

    ${checks.length ? `<section class="card" data-col="side" id="checks">
      <div class="card-head"><h3>Check these payee groups</h3><span class="muted">from your bank imports</span></div>
      <div class="list">${checks.map(({ e, stopped, schedule }) => `
        <div class="row check-item">
          <button class="row-main plain" data-action="edit" data-id="${e.id}">
            <div class="row-title">${esc(e.name)}</div>
            <div class="row-sub">${stopped
              ? `Looks like it stopped · last paid ${fmtDate(stopped)}, usually ${esc(C.FREQ[C.freqOn(e, today)].label.toLowerCase())}`
              : `Looks ${esc(C.FREQ[schedule.frequency].label.toLowerCase())} · ${schedule.variable ? 'about ' : ''}${money(schedule.amount)} each time`}</div>
          </button>
          <div class="check-btns">${stopped
            ? `<button class="btn small" data-action="end-group" data-id="${e.id}" data-end="${stopped}">End it</button>
              <button class="btn small" data-action="keep-group" data-id="${e.id}">Still going</button>`
            : `<button class="btn small" data-action="set-schedule" data-id="${e.id}">Set ${esc(C.FREQ[schedule.frequency].label.toLowerCase())}</button>
              <button class="btn small" data-action="not-regular" data-id="${e.id}" data-freq="${schedule.frequency}">Not regular</button>`}</div>
        </div>`).join('')}
      </div>
      <p class="fine">Stopped payee groups aren’t counted in the forecast until you say they’re still going.</p></section>` : ''}

    <section class="card summary">
      <div class="summary-top">
        <div class="summary-head">${yearly ? 'Per year at today’s rates' : lastYear ? esc(lastYearLabel) : esc(monthLong.format(now))}</div>
        <div class="seg small">
          <button data-action="period" data-period="month" class="${yearly || lastYear ? '' : 'on'}">Month</button>
          <button data-action="period" data-period="year" class="${yearly ? 'on' : ''}" aria-label="Per year at today’s rates">Year</button>
          <button data-action="period" data-period="last12" class="${lastYear ? 'on' : ''}" aria-label="The last 12 months">12 mo</button>
        </div>
      </div>
      ${(() => {
        const t = yearly || lastYear ? yr : cur;
        return `<div class="summary-grid">
        <button class="drill-fig" ${drill({ kind: 'type', value: 'income', label: `Income · ${periodWords}`, amount: t.income })}><span class="k">Income</span><span class="v pos">${money(t.income)}</span></button>
        <button class="drill-fig" ${drill({ kind: 'type', value: 'expense', label: `Expenses · ${periodWords}`, amount: t.expense })}><span class="k">Expenses</span><span class="v out">${money(t.expense)}</span></button>
        <div class="net"><span class="k">${filtered ? 'Net for these tags' : 'Left over'}</span><span class="v ${t.net >= 0 ? 'pos' : 'neg'}">${money(t.net)}</span></div>
      </div>`;
      })()}
      <p class="fine">${yearly
        ? 'Everything running today × 12 (one-offs not included).'
        : lastYear ? 'What the last 12 full months came to, one-offs included.'
        : 'Recurring items are spread evenly per month (e.g. yearly ÷ 12).'}</p>
    </section>

    ${budgets.length ? `<section class="card" data-col="side">
      <div class="card-head"><h3>Budgets</h3><button class="link small-link" data-action="manage-budgets">Edit</button></div>
      <p class="fine">This month</p>
      <div class="cats">${budgets.map(s => {
        const name = s.budget.kind === 'group' ? state.entries.find(e => e.id === s.budget.groupId)?.name || s.budget.label : s.budget.label;
        const value = s.budget.kind === 'group' ? state.entries.find(e => e.id === s.budget.groupId)?.id : s.budget.label;
        return `
        <${value ? 'button' : 'div'} class="cat" ${value ? drill({ kind: s.budget.kind, value, type: 'expense', period: 'month', note: '',
          label: `${s.budget.kind === 'tag' ? '#' : ''}${name} · budget for ${monthLong.format(now)}`, amount: s.spent }) : ''}>
          <div class="cat-top"><span>${s.budget.kind === 'tag' ? '#' : ''}${esc(name)}</span>
            <span>${money(s.spent)} <span class="muted">of ${money(s.budget.amount)}</span></span></div>
          <div class="bar ${s.over ? 'over' : s.near ? 'near' : ''}"><span style="width:${Math.min(100, s.pct * 100).toFixed(1)}%"></span></div>
          <div class="cat-note ${s.over ? 'neg' : ''}">${s.over ? `Over by ${money(-s.left)}` : `${money(s.left)} left`}</div>
        </${value ? 'button' : 'div'}>`;
      }).join('')}
      </div></section>` : ''}

    ${goals.length ? `<section class="card" data-col="side" id="goalsCard">
      <div class="card-head"><h3>Savings goals</h3><button class="link small-link" data-action="manage-goals">Edit</button></div>
      <div class="cats">${goals.map(({ g, s }) => `
        <button class="cat goal" data-action="manage-goals" data-id="${esc(g.id)}" aria-label="${esc(g.name)}: ${esc(money(s.saved))} of ${esc(money(g.target))}">
          <div class="cat-top"><span>${esc(g.name)}</span><span>${money(s.saved)} <span class="muted">of ${money(g.target)}</span></span></div>
          <div class="bar ${s.reached ? 'done' : s.late ? 'over' : ''}"><span style="width:${(s.pct * 100).toFixed(1)}%"></span></div>
          <div class="cat-note ${s.late ? 'neg' : s.reached ? 'pos' : ''}">${s.missing ? (g.source === 'account' ? 'No balance from that account yet' : 'Its payee group has gone — edit the goal')
            : s.reached ? 'Reached'
            : s.late ? `${money(s.left)} to go · was due ${esc(fmtDate(g.date))}`
            : s.perMonth != null ? `${money(s.left)} to go · ${money(s.perMonth)} a month to reach it by ${esc(fmtDate(g.date))}`
            : `${money(s.left)} to go · ${Math.round(s.pct * 100)}%`}</div>
        </button>`).join('')}
      </div></section>` : ''}

    ${pd ? (() => {
      const total = M.balanceTotal(state.settings); // the accounts you chose, from their statements
      const bal = total || state.settings.balance;
      const balAge = bal ? C.daysBetween(bal.date, today) : 0;
      let running = bal ? bal.amount : 0;
      const rows = pd.items.map(i => {
        running += i.amount;
        return `<div class="pd-row">
          <span class="pd-date">${i.overdue ? '<span class="neg">Overdue</span>' : esc(dayShort.format(C.parse(i.date)))}</span>
          <span class="pd-name">${esc(i.e.name)}</span>
          <span class="pd-amt ${i.amount < 0 ? 'out' : 'pos'}">${i.amount < 0 ? '−' : '+'}${i.e.variable ? '≈' : ''}${money(Math.abs(i.amount))}</span>
          ${bal ? `<span class="pd-left ${running < 0 ? 'neg' : ''}">${money(running)}</span>` : ''}
        </div>`;
      }).join('');
      const leftAtEnd = bal ? bal.amount + pd.net : null;
      return `<section class="card" data-col="side">
        <div class="card-head"><h3>Until payday</h3><span class="muted">${esc(pd.main.name)} · ${fmtDate(pd.payday)} · ${relDays(pd.days)}</span></div>
        ${total ? `<div class="row static balance-row">
          <div class="row-main"><div class="row-title">Balance now</div>
            <div class="row-sub">${esc(total.keys.map(accountName).join(' + '))} · from statements, ${relDays(-balAge)}${balAge > 2 ? ' — import newer ones for accuracy' : ''}
              · <button type="button" class="link small-link" data-action="open-accounts">Change</button></div></div>
          <span class="balance-total">${money(total.amount)}</span>
        </div>` : `<label class="row static balance-row">
          <div class="row-main"><div class="row-title">Balance now</div>
            <div class="row-sub">${bal ? `${bal.account ? `from the ${esc(accountName(bal.account))} statement,` : 'entered'} ${relDays(-balAge)}${balAge > 2 ? ' — update it for accuracy' : ''}` : 'Optional — see what’s left after each payment'}${
              M.accountsOf(state.settings).some(a => a.balance && !a.archived) ? ' · or add up <button type="button" class="link small-link" data-action="open-accounts">your accounts</button>' : ''}</div></div>
          <input id="balance" inputmode="decimal" placeholder="0.00" value="${bal ? bal.amount.toFixed(2) : ''}" aria-label="Current balance">
        </label>`}
        <div class="pd-summary">
          <div><span class="k">Going out</span><span class="v out">${money(pd.out)}</span></div>
          ${pd.in ? `<div><span class="k">Coming in</span><span class="v pos">${money(pd.in)}</span></div>` : ''}
          ${bal ? `<div><span class="k">Left before payday</span><span class="v ${leftAtEnd < 0 ? 'neg' : 'pos'}">${money(leftAtEnd)}</span></div>` : ''}
        </div>
        ${pd.items.length ? `<details class="pd-details"${pd.items.length <= 5 ? ' open' : ''}>
          <summary>${pd.items.length} payment${pd.items.length === 1 ? '' : 's'} before payday</summary>
          <div class="pd-list">${rows}</div>
        </details>` : '<p class="fine">Nothing due before payday.</p>'}
      </section>`;
    })() : ''}

    <section class="card">
      <div class="card-head">
        <h3>Over time</h3>
        <div class="seg small">
          ${[[6, '6M'], [12, '1Y'], [24, '2Y'], ['all', 'All']].map(([v, l]) =>
            `<button data-action="range" data-range="${v}" class="${state.range === v ? 'on' : ''}">${l}</button>`).join('')}
        </div>
      </div>
      <div class="seg small chart-mode" role="group" aria-label="What the chart shows">
        <button data-action="chart-mode" data-mode="flow" class="${compare ? '' : 'on'}">Income &amp; expenses</button>
        <button data-action="chart-mode" data-mode="compare" class="${compare ? 'on' : ''}">vs last year</button>
      </div>
      <div class="chart">${chartCtl.svg}</div>
      <div class="legend">${compare
        ? '<span class="sw expense"></span>Spending <span class="sw prev"></span>Same month a year earlier'
        : '<span class="sw income"></span>Income <span class="sw expense"></span>Expenses'}</div>
      <div class="readout" id="readout"></div>
      ${compare ? yoyTable(yoy.slice(0, currentIdx + 1)) : insight.length ? `<ul class="insight">${insight.join('')}</ul>` : ''}
    </section>

    ${changes.length ? `<section class="card">
      <div class="card-head"><h3>Biggest changes</h3><span class="muted">since ${monthYear.format(C.parse(sinceISO))}</span></div>
      <div class="list">${changes.map(({ e, before, after, diff, kind }) => {
        const good = e.type === 'income' ? diff > 0 : diff < 0;
        const sub = kind === 'new' ? `New · ${money(after * k)}${per}`
          : kind === 'ended' ? `Ended · was ${money(before * k)}${per}`
          : `${money(before * k)} → ${money(after * k)}${per}`;
        return `<button class="row" data-action="edit" data-id="${e.id}">
          <div class="row-main"><div class="row-title">${esc(e.name)}</div><div class="row-sub">${sub}</div></div>
          <div class="row-amt ${good ? 'pos' : 'neg'}">${diff > 0 ? '+' : '−'}${money(Math.abs(diff) * k)}${per}</div>
        </button>`;
      }).join('')}</div>
      <p class="fine">Change in ${yearly || lastYear ? 'yearly' : 'monthly'} cost, your share. Green is good for you, red is not.</p>
    </section>` : ''}

    ${contracts.length ? `<section class="card" data-col="side">
      <div class="card-head"><h3>Contracts</h3></div>
      <div class="list">${contracts.map(({ e, notice, noticeDays, endDays, days }) => `
        <button class="row" data-action="edit" data-id="${e.id}">
          <div class="row-main">
            <div class="row-title">${esc(e.name)}</div>
            <div class="row-sub">${endDays < 0
              ? `Out of contract since ${fmtDate(e.contractEnd)} — worth checking for a better deal`
              : noticeDays !== null && noticeDays >= 0
                ? `Give notice by <strong>${fmtDate(notice)}</strong> (${relDays(noticeDays)}) · ends ${fmtDate(e.contractEnd)}`
                : `Ends ${fmtDate(e.contractEnd)} · ${relDays(endDays)} · ${e.endsAtExpiry ? 'will stop' : 'then rolls over'}${notice ? ' · notice date passed' : ''}`}</div>
          </div>
          <span class="pill ${endDays < 0 ? 'warn' : days <= 14 ? 'soon' : ''}">${endDays >= 0 ? `${days}d` : 'Expired'}</span>
        </button>`).join('')}
      </div></section>` : ''}

    ${upcoming.length ? `<section class="card" data-col="side">
      <div class="card-head"><h3>Next 14 days</h3></div>
      <div class="list">${upcoming.map(({ e, due }) => `
        <button class="row" data-action="edit" data-id="${e.id}">
          <div class="row-main">
            <div class="row-title">${esc(e.name)}</div>
            <div class="row-sub">${fmtDate(due)} · ${relDays(C.daysBetween(today, due))}${e.method ? ' · ' + esc(e.method) : ''}</div>
          </div>
          <div class="row-amt ${e.type === 'income' ? 'pos' : 'out'}">${signed(e, dueAmount(e, due))}</div>
        </button>`).join('')}
      </div></section>` : ''}

    ${aside.bills.length || aside.soon.length ? `<section class="card aside" data-col="side" id="setAside">
      <div class="card-head"><h3>Set aside</h3><span class="muted">bills not paid monthly</span></div>
      ${aside.bills.length ? `<div class="aside-sum">
        <div><span class="muted">Put aside a month</span><strong>${money(aside.perMonth)}</strong></div>
        <div><span class="muted">Should be aside by now</span><strong>${money(aside.byNow)}</strong></div>
      </div>` : ''}
      ${aside.soon.length ? `<div class="group-title">Due in the next ${aside.days} days · ${money(aside.soonTotal)}</div>
      <div class="list">${aside.soon.map(asideRow).join('')}</div>` : ''}
      ${later.length ? `<div class="group-title">Later</div>
      <div class="list">${later.slice(0, 6).map(asideRow).join('')}</div>` : ''}
      ${aside.bills.length ? `<p class="fine">Putting aside ${money(aside.perMonth)} a month covers each of these when it’s due. “By now” is the part
        of each bill’s period gone by: about what should be put aside for it already. Your share.</p>` : ''}
    </section>` : ''}

    ${catList.length ? `<section class="card">
      <div class="card-head"><h3>Where it goes</h3></div>
      <div class="seg small breakdown-seg" role="group" aria-label="Where it goes, by">
        ${[['category', 'Category'], ['group', 'Payee group'], ['tag', 'Tag'], ['payee', 'Payee'], ['account', 'Account'], ['method', 'Method']].map(([v, l]) =>
          `<button data-action="breakdown" data-by="${v}" class="${(state.breakdown || 'category') === v ? 'on' : ''}">${l}</button>`).join('')}
      </div>
      <p class="fine">${yearly ? 'Per year at today’s rates' : lastYear ? esc(lastYearLabel) : 'This month'}${byTag ? ' · something with several tags counts towards each'
        : byPays ? ` · each payee group shared out by its payments${state.breakdown === 'account' ? '; bills with none imported yet are under “No account recorded”' : ''}` : ''}</p>
      <div class="cats">${catList.map(([name, v]) => {
        // "Untagged" and "12 other payee groups" are made up of several things, so they don't open
        const target = byTag ? (name.startsWith('#') ? { kind: 'tag', value: name.slice(1) } : null)
          : byGroup ? (groupIds[name] ? { kind: 'group', value: groupIds[name] } : null)
          : byPays ? (catList.length === allCats.length || allCats.slice(0, 12).some(x => x[0] === name)) && name !== NO_ACCOUNT && name !== NOT_SET
            ? { kind: byPays, value: name } : null
          : { kind: 'category', value: name };
        const tag = target ? 'button' : 'div';
        return `
        <${tag} class="cat" ${target ? drill({ ...target, type: 'expense', label: `${name} · ${periodWords}`, amount: Math.round(v * 100) / 100 }) : ''}>
          <div class="cat-top"><span>${esc(name)}</span><span>${money(v)} <span class="muted">${Math.round((v / (yearly || lastYear ? yr.expense : cur.expense)) * 100)}%</span></span></div>
          <div class="bar"><span style="width:${((v / catMax) * 100).toFixed(1)}%"></span></div>
        </${tag}>`;
      }).join('')}
      </div></section>` : ''}
    </div>
  `;
  splitColumns($('.ov-cols', view));

  const svg = $('.chart-svg', view);
  const select = i => { state.sel = i; chartCtl.highlight(svg, i); updateReadout(currentIdx); };
  select(state.sel);
  attachChart(svg, chartCtl, select, { tip: i => chartTip(chartData[i], i > currentIdx, compare ? ['expense', 'prev'] : undefined) });
}

/** "vs last year": the months shown, newest first, with what they came to a year earlier. */
function yoyTable(rows) {
  const shown = rows.slice().reverse().slice(0, 12);
  const pct = r => (r.pct === null ? 'new' : Math.abs(r.pct) < 1 ? '<1%' : `${r.pct > 0 ? '+' : '−'}${Math.round(Math.abs(r.pct))}%`);
  const sum = k => rows.reduce((n, r) => n + r[k], 0);
  const tot = { now: sum('now'), before: sum('before') };
  tot.diff = tot.now - tot.before;
  return `<div class="yoy">
    <div class="yoy-row yoy-head"><span>Month</span><span>Spending</span><span>A year earlier</span><span>Change</span></div>
    ${shown.map(r => `<div class="yoy-row">
      <span>${esc(monthYear.format(new Date(r.y, r.m, 1)))}</span>
      <span>${money(r.now)}</span>
      <span class="muted">${r.before > 0.005 ? money(r.before) : '—'}</span>
      <span class="${Math.abs(r.diff) < 0.005 ? 'muted' : r.diff > 0 ? 'neg' : 'pos'}">${Math.abs(r.diff) < 0.005 ? '—' : `${r.diff > 0 ? '+' : '−'}${money(Math.abs(r.diff))}`}<small>${pct(r)}</small></span>
    </div>`).join('')}
    ${rows.length > 1 ? `<div class="yoy-row yoy-total"><span>${rows.length} months</span><span>${money(tot.now)}</span><span class="muted">${money(tot.before)}</span>
      <span class="${tot.diff > 0.005 ? 'neg' : tot.diff < -0.005 ? 'pos' : 'muted'}">${Math.abs(tot.diff) < 0.005 ? '—' : `${tot.diff > 0 ? '+' : '−'}${money(Math.abs(tot.diff))}`}</span></div>` : ''}
    <p class="fine">Spending each month next to the same month a year before, your share. Red is more than a year ago, green is less.
      Months before your first payee group show nothing to compare with.</p>
  </div>`;
}

/** What the mouse shows over a month of the chart (a click shows it below, with its payments). */
export function chartTip(d, forecast, keys = ['income', 'expense']) {
  const names = { income: 'Income', expense: keys.includes('prev') ? 'Spending' : 'Expenses', prev: 'A year earlier' };
  return `<div class="c-tip-month">${esc(monthLong.format(new Date(d.y, d.m, 1)))}${forecast ? ' <span>forecast</span>' : ''}</div>
    ${keys.map(k => `<div class="c-tip-row"><i class="sw ${k}"></i>${names[k]}<b>${money(d[k])}</b></div>`).join('')}
    ${keys.includes('prev') ? `<div class="c-tip-row c-tip-net">Change<b class="${d.expense - d.prev > 0.005 ? 'neg' : 'pos'}">${d.expense >= d.prev ? '+' : '−'}${money(Math.abs(d.expense - d.prev))}</b></div>`
      : keys.length > 1 ? `<div class="c-tip-row c-tip-net">Net<b class="${d.net >= 0 ? 'pos' : 'neg'}">${money(d.net)}</b></div>` : ''}`;
}

// Wide screens: cards marked data-col="side" go in a narrower right-hand column. On a phone the
// columns are display: contents, and `order` keeps the cards in the order they were written.
function splitColumns(cols) {
  const main = document.createElement('div'), side = document.createElement('div');
  main.className = 'ov-main'; side.className = 'ov-side';
  [...cols.children].forEach((c, i) => { c.style.order = i; (c.dataset.col === 'side' ? side : main).append(c); });
  cols.append(main, side);
}

export function updateReadout(currentIdx) {
  const d = chartData[state.sel];
  if (!d) return;
  const label = monthLong.format(new Date(d.y, d.m, 1)) + (state.sel > currentIdx ? ' (forecast)' : '');
  const before = monthLong.format(new Date(d.y - 1, d.m, 1));
  const diff = d.expense - (d.prev ?? 0);
  $('#readout').innerHTML = `
    <div class="ro-month">${esc(label)}</div>
    ${state.chartMode === 'compare' ? `<div class="ro-grid">
      <span><i class="sw expense"></i>${money(d.expense)}</span>
      <span><i class="sw prev"></i>${money(d.prev)} <span class="muted ro-sub">in ${esc(before)}</span></span>
      <span class="${Math.abs(diff) < 0.005 ? 'muted' : diff > 0 ? 'neg' : 'pos'}">${Math.abs(diff) < 0.005 ? 'Same as a year earlier'
        : `${diff > 0 ? 'Up' : 'Down'} ${money(Math.abs(diff))}${d.prev > 0.005 ? ` (${Math.round((Math.abs(diff) / d.prev) * 100)}%)` : ''}`}</span>
    </div>` : `<div class="ro-grid">
      <span><i class="sw income"></i>${money(d.income)}</span>
      <span><i class="sw expense"></i>${money(d.expense)}</span>
      <span class="${d.net >= 0 ? 'pos' : 'neg'}">Net ${money(d.net)}</span>
    </div>`}
    ${state.sel <= currentIdx ? `<button class="link small-link ro-drill" data-action="drill" data-kind="month" data-value=""
      data-period="m:${d.y}-${String(d.m + 1).padStart(2, '0')}" data-type="all" data-label="${esc(monthLong.format(new Date(d.y, d.m, 1)))}" data-amount=""
      data-note="">See the payments ›</button>` : ''}`;
}
