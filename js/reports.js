// Reports built on top of the core maths: biggest changes, yearly totals, budgets,
// "until payday" and spreadsheet (CSV) export. Pure functions — no DOM — so they're testable.
import * as C from './calc.js';
import * as M from './model.js';

/** Monthly cost on a date (your share), or 0 if the entry isn't running then. One-offs are 0. */
export function monthlyAt(e, dateISO) {
  if (e.frequency === 'once' || e.startDate > dateISO) return 0;
  const stop = C.stopDate(e);
  if (stop && stop < dateISO) return 0;
  return C.monthlyEquivalent(e, dateISO);
}

/** Entries whose monthly cost changed most between two dates (new and ended ones included). */
export function biggestChanges(entries, fromISO, toISO, limit = 5) {
  const rows = [];
  for (const e of entries) {
    if (e.frequency === 'once') continue;
    const before = monthlyAt(e, fromISO), after = monthlyAt(e, toISO);
    const diff = after - before;
    if (Math.abs(diff) < 0.005) continue;
    const kind = before === 0 ? 'new' : after === 0 ? 'ended' : diff > 0 ? 'up' : 'down';
    rows.push({ e, before, after, diff, kind });
  }
  return rows.sort((a, b) => Math.abs(b.diff) - Math.abs(a.diff)).slice(0, limit);
}

/** Yearly totals at today's rates: 12 × the monthly cost of everything running on that date. */
export function annualTotals(entries, dateISO) {
  let income = 0, expense = 0;
  for (const e of entries) {
    const v = 12 * monthlyAt(e, dateISO);
    if (e.type === 'income') income += v; else expense += v;
  }
  return { income, expense, net: income - expense };
}

/** The 12 full calendar months before the one `now` is in: [{ y, m }], oldest first. */
export function lastTwelveMonths(now = new Date()) {
  return Array.from({ length: 12 }, (_, i) => {
    const d = new Date(now.getFullYear(), now.getMonth() - 12 + i, 1);
    return { y: d.getFullYear(), m: d.getMonth() };
  });
}

/** What one group came to over the last 12 full months, month by month as the chart counts it. */
export const lastYearAmount = (e, now = new Date()) =>
  lastTwelveMonths(now).reduce((s, { y, m }) => s + C.monthAmount(e, y, m), 0);

/** Totals over the last 12 full months (what actually applied, one-offs included). */
export function lastYearTotals(entries, now = new Date()) {
  let income = 0, expense = 0;
  for (const e of entries) {
    const v = lastYearAmount(e, now);
    if (e.type === 'income') income += v; else expense += v;
  }
  return { income, expense, net: income - expense };
}

// ---------- This year vs last year ----------

/**
 * Each month's spending (or income) next to the same month a year earlier:
 * [{ y, m, now, before, diff, pct }] for `count` months from (y, m0). pct is null when there was
 * nothing a year earlier.
 */
export function yearOnYear(entries, y, m0, count, key = 'expense') {
  const now = C.series(entries, y, m0, count);
  const before = C.series(entries, y - 1, m0, count);
  return now.map((d, i) => {
    const b = before[i][key], n = d[key];
    return { y: d.y, m: d.m, now: n, before: b, diff: n - b, pct: b > 0.005 ? ((n - b) / b) * 100 : null };
  });
}

// ---------- Where it goes, by payee, account or method ----------

/**
 * Each expense group's amount for the period (amountOf(e)), shared out between payees, accounts or
 * methods in proportion to its payments: those from `from` to `to` if there are any, else those in
 * the year before `to`. A group with no payments goes to fallbackOf(e). So the parts always add up
 * to the same Expenses figure as the other breakdowns.
 *   keyOf(p, e) — the payee, account or method a payment counts towards.
 * Returns [[key, amount]], biggest first.
 */
export function splitByPayments(entries, { amountOf, keyOf, fallbackOf, from, to }) {
  const out = new Map();
  const add = (k, v) => { if (v > 0.005) out.set(k, (out.get(k) || 0) + v); };
  const yearBefore = C.addDaysISO(to, -365);
  for (const e of entries) {
    if (e.type !== 'expense') continue;
    const v = amountOf(e);
    if (!(v > 0.005)) continue;
    const weigh = pays => {
      const by = new Map();
      for (const p of pays) {
        const k = keyOf(p, e);
        by.set(k, (by.get(k) || 0) + p.amount * C.payShareOf(p, e));
      }
      return [...by].filter(([, w]) => w > 0.005);
    };
    const all = e.payments || [];
    let parts = weigh(all.filter(p => p.date >= from && p.date <= to));
    if (!parts.length) parts = weigh(all.filter(p => p.date > yearBefore && p.date <= to));
    const total = parts.reduce((n, [, w]) => n + w, 0);
    if (!parts.length) add(fallbackOf(e), v);
    else for (const [k, w] of parts) add(k, (v * w) / total);
  }
  return [...out].sort((a, b) => b[1] - a[1]);
}

// ---------- Budgets ----------

/** Does an expense count towards a budget? (a group, a category or a tag, ignoring capitals) */
export function inBudget(e, budget) {
  if (e.type !== 'expense') return false;
  const label = budget.label.toLowerCase();
  if (budget.kind === 'group') return budget.groupId ? e.id === budget.groupId : e.name.toLowerCase() === label;
  return budget.kind === 'tag'
    ? (e.tags || []).some(t => t.toLowerCase() === label)
    : (e.category || '').toLowerCase() === label;
}

/**
 * Spending against a monthly budget for calendar month (y, m0). A tag budget also counts payments
 * tagged on their own, from groups without the tag (what was paid; no forecast).
 */
export function budgetStatus(entries, budget, y, m0) {
  let spent = 0;
  for (const e of entries) {
    if (inBudget(e, budget)) spent += C.monthAmount(e, y, m0);
    else if (budget.kind === 'tag' && e.type === 'expense') {
      const pays = (e.payments || []).filter(p => C.paymentHasTag(p, e, budget.label));
      if (pays.length) spent += C.monthAmount(C.paymentsPart(e, pays), y, m0);
    }
  }
  const pct = budget.amount > 0 ? spent / budget.amount : 0;
  return { budget, spent, left: budget.amount - spent, pct, over: spent > budget.amount + 0.005, near: pct >= 0.9 };
}

/** Budgets that an edit pushed over, or made worse while already over (to warn after saving). */
export function newlyOver(before, after, budgets, y, m0) {
  return budgets
    .map(b => ({ was: budgetStatus(before, b, y, m0), now: budgetStatus(after, b, y, m0) }))
    .filter(x => x.now.over && x.now.spent > x.was.spent + 0.005)
    .map(x => x.now);
}

// ---------- Until payday ----------

/**
 * Everything due from today until the day before next payday.
 * Payday = next payment of the chosen income entry, or of your biggest recurring income.
 * Manual payments already marked paid are skipped; overdue manual ones are included as due today.
 */
export function untilPayday(entries, today = C.todayISO(), paydayEntryId = null) {
  const incomes = entries.filter(e => e.type === 'income' && e.frequency !== 'once' && !C.isEnded(e, today) && !C.isIrregular(e, today));
  if (!incomes.length) return null;
  const main = incomes.find(e => e.id === paydayEntryId)
    || [...incomes].sort((a, b) => C.monthlyEquivalent(b, today) - C.monthlyEquivalent(a, today))[0];
  const payday = C.nextPaymentDue(main, C.addDaysISO(today, 1));
  if (!payday) return null;
  const lastDay = C.addDaysISO(payday, -1);

  const items = [];
  for (const { e, due } of C.toPay(entries, today, 0)) {
    if (due < today) items.push({ e, date: today, due, overdue: true, amount: signedAmount(e, due) });
  }
  for (const e of entries) {
    if (e.id === main.id) continue;
    for (const d of C.occurrences(e, today, lastDay)) {
      if ((e.manual && C.isPaid(e, d)) || C.isSkipped(e, d)) continue;
      items.push({ e, date: d, due: d, overdue: false, amount: signedAmount(e, d) });
    }
  }
  items.sort((a, b) => a.date.localeCompare(b.date) || a.amount - b.amount);
  const out = items.filter(i => i.amount < 0).reduce((s, i) => s - i.amount, 0);
  const inc = items.filter(i => i.amount > 0).reduce((s, i) => s + i.amount, 0);
  return { main, payday, days: C.daysBetween(today, payday), items, out, in: inc, net: inc - out };
}

/**
 * Setting money aside for bills paid less often than monthly (quarterly, every 6 months, yearly):
 * what to put aside each month to have each one covered when it's due, and about how much should
 * be put aside by now for each next payment (the part of its period gone by). Expenses only, your
 * share; ended, stopped and skipped ones left out. `soon` adds one-offs not paid yet, due within `days`.
 */
export function setAside(entries, today = C.todayISO(), days = 60) {
  const bills = [];
  const soon = [];
  const horizon = C.addDaysISO(today, days);
  for (const e of entries) {
    if (e.type !== 'expense' || e.partOf) continue;
    if (e.frequency === 'once') {
      if (!(e.payments || []).length && e.startDate >= today && e.startDate <= horizon) {
        soon.push({ e, due: e.startDate, amount: C.shareOf(e) * C.priceOn(e, e.startDate), once: true });
      }
      continue;
    }
    if (C.isEnded(e, today) || C.looksStopped(e, today)) continue;
    const months = C.FREQ[C.freqOn(e, today)].months;
    if (!(months >= 3)) continue;
    const due = C.nextPaymentDue(e, today);
    if (!due) continue;
    const amount = C.shareOf(e) * C.estimateOn(e, due);
    if (!(amount > 0)) continue;
    const from = C.iso(C.addMonths(C.parse(due), -months));     // the period this payment covers
    const part = Math.min(1, Math.max(0, C.daysBetween(from, today) / C.daysBetween(from, due)));
    const bill = { e, due, amount, perMonth: amount / months, byNow: amount * part, months };
    bills.push(bill);
    if (due <= horizon) soon.push(bill);
  }
  const byDue = (a, b) => a.due.localeCompare(b.due) || b.amount - a.amount;
  bills.sort(byDue);
  soon.sort(byDue);
  const sum = (list, k) => list.reduce((t, b) => t + b[k], 0);
  return { bills, soon, perMonth: sum(bills, 'perMonth'), byNow: sum(bills, 'byNow'), soonTotal: sum(soon, 'amount'), days };
}

// ---------- Calendar (.ics) ----------

/**
 * Dates worth a calendar reminder: each contract's notice deadline and end date still ahead, and the
 * next payment of each bill paid quarterly or less often (plus one-off payments not made yet).
 * `money` and `date` write an amount and a date. Sorted by date.
 */
export function calendarEvents(entries, today = C.todayISO(), { money = n => n.toFixed(2), date = d => d } = {}) {
  const out = [];
  for (const e of entries) {
    if (e.partOf || e.frequency === 'once' || !e.contractEnd || (e.endDate && e.endDate < today)) continue;
    const notice = C.noticeBy(e);
    if (notice && notice >= today) {
      out.push({ id: `${e.id}-notice`, date: notice, alarm: 7, title: `Give notice: ${e.name}`,
        text: `Notice needed: ${e.noticeDays} days before the contract ends on ${date(e.contractEnd)}.` });
    }
    if (e.contractEnd >= today) {
      out.push({ id: `${e.id}-end`, date: e.contractEnd, alarm: 7, title: `${e.name} contract ends`,
        text: e.endsAtExpiry ? 'It stops then.' : 'It rolls over after this unless you cancel or switch.' });
    }
  }
  const { bills, soon } = setAside(entries, today, 366);
  for (const b of [...bills, ...soon.filter(x => x.once)]) {
    out.push({ id: `${b.e.id}-due-${b.due}`, date: b.due, alarm: 3, title: `${b.e.name} due · ${money(b.amount)}`,
      text: b.once ? 'One-off payment.' : `${C.FREQ[C.freqOn(b.e, today)].label} bill${C.shareOf(b.e) < 1 ? ' (your share)' : ''}.` });
  }
  return out.sort((a, b) => a.date.localeCompare(b.date) || a.title.localeCompare(b.title));
}

/** Text for an .ics value: backslash, comma, semicolon and new lines escaped. */
const icsText = s => String(s).replace(/[\\,;]/g, m => `\\${m}`).replace(/\r?\n/g, '\\n');
/** Lines over 75 bytes are folded onto the next line, starting with a space (RFC 5545). */
function icsFold(line) {
  const parts = [];
  let cur = '', bytes = 0;
  for (const ch of line) {
    const n = new TextEncoder().encode(ch).length;
    if (bytes + n > (parts.length ? 74 : 75)) { parts.push(cur); cur = ''; bytes = 0; }
    cur += ch; bytes += n;
  }
  parts.push(cur);
  return parts.join('\r\n ');
}

/** An .ics calendar of all-day events, each with a reminder `alarm` days before at 9am. */
export function toICS(events, stamp = new Date()) {
  const day = d => d.replaceAll('-', '');
  const dtstamp = stamp.toISOString().replace(/[-:]/g, '').replace(/\.\d+/, '');
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Budget app//EN', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH'];
  for (const ev of events) {
    lines.push('BEGIN:VEVENT', `UID:${ev.id}@budget-app`, `DTSTAMP:${dtstamp}`,
      `DTSTART;VALUE=DATE:${day(ev.date)}`, `DTEND;VALUE=DATE:${day(C.addDaysISO(ev.date, 1))}`,
      `SUMMARY:${icsText(ev.title)}`, ...(ev.text ? [`DESCRIPTION:${icsText(ev.text)}`] : []), 'TRANSP:TRANSPARENT');
    if (ev.alarm) {
      // all-day events start at midnight: 15 hours before the day after is 9am, `alarm` days ahead
      lines.push('BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${icsText(ev.title)}`,
        `TRIGGER:-P${ev.alarm - 1}DT15H`, 'END:VALARM');
    }
    lines.push('END:VEVENT');
  }
  lines.push('END:VCALENDAR');
  return lines.map(icsFold).join('\r\n') + '\r\n';
}

const signedAmount = (e, d) => (e.type === 'income' ? 1 : -1) * C.shareOf(e) * C.estimateOn(e, d);

// ---------- Spreadsheet (CSV) export ----------

/** Round to pennies, halves away from zero, without float surprises (12.345 → 12.35). */
const round2 = n => Math.sign(n) * Math.round(Number((Math.abs(n) * 100).toPrecision(12))) / 100;

/**
 * One CSV cell. Numbers are written plainly; text is quoted when needed, and text that a spreadsheet
 * would treat as a formula (starting = + - @) is prefixed with ' so it can't run as one.
 */
export function csvCell(v) {
  if (v == null) return '';
  if (typeof v === 'number') return Number.isFinite(v) ? String(round2(v)) : '';
  if (typeof v === 'boolean') return v ? 'Yes' : 'No';
  let s = String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
  return /[",\r\n]|^\s|\s$/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/** Rows → CSV text (with a BOM so Excel reads £/€ correctly). */
export const toCSV = rows => '﻿' + rows.map(r => r.map(csvCell).join(',')).join('\r\n') + '\r\n';

export function entriesRows(entries, today = C.todayISO()) {
  const head = ['Name', 'Type', 'Category', 'Payment method', 'How often (now)', 'Amount (full bill)', 'Your share %',
    'Per month (your share)', 'Per year (your share)', 'First payment', 'Next payment', 'Contract ends',
    'Notice (days)', 'Cancelled on', 'Amount varies', 'Manual', 'Tags', 'Notes'];
  const rows = [...entries]
    .sort((a, b) => a.type.localeCompare(b.type) || a.name.localeCompare(b.name))
    .map(e => {
      const once = e.frequency === 'once';
      return [
        e.name, e.type === 'income' ? 'Income' : 'Expense', e.category, e.method,
        C.FREQ[once ? 'once' : C.freqOn(e, today)].label,
        once ? C.priceOn(e, e.startDate) : C.estimateOn(e, today),
        e.share ?? 100, monthlyAt(e, today), 12 * monthlyAt(e, today),
        e.startDate, C.nextPaymentDue(e, today), e.contractEnd, e.noticeDays, e.endDate,
        !!e.variable, !!e.manual, (e.tags || []).join(' '), e.notes,
      ];
    });
  return [head, ...rows];
}

export function paymentsRows(entries, settings = {}) {
  const head = ['Date', 'Name', 'Type', 'Category', 'Amount (full bill)', 'Your share', 'For payment due', 'Note',
    'Payee', 'Account', 'Payment method', 'Tags', 'Your note'];
  const rows = [];
  for (const e of entries) for (const p of e.payments || []) {
    rows.push([p.date, e.name, e.type === 'income' ? 'Income' : 'Expense', e.category, p.amount,
      p.amount * C.payShareOf(p, e), p.due, p.note, p.payee ? M.keyTitle(settings, p.payee) : '',
      p.account ? M.accountName(settings, p.account) : '', p.method || (p.source ? '' : e.method), C.paymentTags(p, e).join(' '), p.memo || '']);
  }
  rows.sort((a, b) => a[0].localeCompare(b[0]));
  return [head, ...rows];
}

/** Payees: name, group (or rule), the bank's spellings, and their payments. */
export function payeesRows(entries, settings = {}) {
  const head = ['Payee', 'Payee group', 'Bank spellings', 'Payments', 'Total'];
  const byId = new Map(entries.map(e => [e.id, e]));
  const rows = M.payeesOf(settings).map(p => {
    const keys = new Set(p.keys);
    const pays = entries.flatMap(e => (e.payments || []).filter(x => keys.has(x.payee)).map(x => (e.type === 'expense' ? x.amount : -x.amount)));
    const group = p.rule === 'ignore' ? 'Always ignored' : p.rule === 'transfer' ? 'Transfer' : byId.get(p.groupId)?.name || 'Ungrouped';
    return [M.payeeTitle(p), group, p.keys.join(' | '), pays.length, pays.reduce((n, a) => n + a, 0)];
  }).sort((a, b) => a[0].localeCompare(b[0]));
  return [head, ...rows];
}

export function monthlyRows(entries, y, m0, count) {
  const head = ['Month', 'Income', 'Expenses', 'Net'];
  return [head, ...C.series(entries, y, m0, count).map(s =>
    [`${s.y}-${String(s.m + 1).padStart(2, '0')}`, s.income, s.expense, s.net])];
}
