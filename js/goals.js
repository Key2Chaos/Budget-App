// Savings goals (Dec 2026): a target, an optional date, and how much is saved so far — typed in,
// an account's balance from its newest statement, or what's gone to a payee group (e.g. regular
// transfers to savings) since the goal began. Pure — no DOM, no storage — so it's testable.
//
//   settings.goals: [{ id, name, target, date, source, saved, account, groupId, from }]
//     source  — 'manual' (saved is typed in) | 'account' (account's balance) | 'group' (paid to groupId since `from`)
//     date    — the date to reach it by, or null
import * as C from './calc.js';

const isDate = v => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v);
const num = v => (typeof v === 'string' ? parseFloat(v) : Number(v));
const round = n => Math.round(n * 100) / 100;

/** Goals as stored: a name, a target above 0, a known source. */
export function normalizeGoals(list) {
  const seen = new Set(), out = [];
  for (const g of Array.isArray(list) ? list : []) {
    if (!g || typeof g !== 'object' || typeof g.id !== 'string' || !g.id || seen.has(g.id)) continue;
    const name = String(g.name ?? '').replace(/\s+/g, ' ').trim().slice(0, 60);
    const target = num(g.target);
    if (!name || !(target > 0)) continue;
    const source = ['account', 'group'].includes(g.source) ? g.source : 'manual';
    const saved = num(g.saved);
    seen.add(g.id);
    out.push({
      ...g, id: g.id, name, target: round(target), source,
      date: isDate(g.date) ? g.date : null,
      saved: Number.isFinite(saved) ? round(saved) : 0,
      account: source === 'account' && typeof g.account === 'string' ? g.account : null,
      groupId: source === 'group' && typeof g.groupId === 'string' ? g.groupId : null,
      from: isDate(g.from) ? g.from : null,
    });
  }
  return out;
}

/**
 * What's gone to a payee group from `from` to `to`: its payments, your share; a group with a
 * fixed amount and no payments logged counts its schedule instead (e.g. a monthly transfer to savings).
 */
export function paidToGroup(e, from, to) {
  if (!e) return 0;
  const sign = e.type === 'income' ? -1 : 1; // money in to a group (income) takes from a goal
  const pays = (e.payments || []).filter(p => p.date >= from && p.date <= to);
  if (pays.length) return sign * pays.reduce((n, p) => n + p.amount * C.payShareOf(p, e), 0);
  if (e.variable || C.isIrregular(e, to)) return 0;
  return sign * C.occurrences(e, from, to).filter(d => !C.isSkipped(e, d))
    .reduce((n, d) => n + C.shareOf(e) * C.estimateOn(e, d), 0);
}

/**
 * Where a goal is: { saved, pct, left, reached, late, monthsLeft, perMonth, missing }.
 *   perMonth  — what to put away each month from now to reach it by its date (null with no date)
 *   missing   — its account or payee group has gone (or the account has no balance yet)
 */
export function goalStatus(g, entries, settings, today = C.todayISO()) {
  let saved = g.saved || 0, missing = false;
  if (g.source === 'account') {
    const a = (settings.accounts || []).find(x => x.key.toLowerCase() === String(g.account).toLowerCase());
    missing = !a?.balance;
    saved = a?.balance ? a.balance.amount : 0;
  } else if (g.source === 'group') {
    const e = entries.find(x => x.id === g.groupId);
    missing = !e;
    saved = paidToGroup(e, g.from || '0000-01-01', today);
  }
  saved = round(saved);
  const left = round(Math.max(0, g.target - saved));
  const reached = left < 0.005;
  const days = g.date ? C.daysBetween(today, g.date) : null;
  const late = !reached && days !== null && days < 0;
  const monthsLeft = days === null ? null : Math.max(1, Math.round(days / 30.44));
  return {
    saved, left, reached, late, monthsLeft, missing,
    pct: Math.max(0, Math.min(1, saved / g.target)),
    perMonth: reached || days === null || late ? null : round(left / monthsLeft),
  };
}
