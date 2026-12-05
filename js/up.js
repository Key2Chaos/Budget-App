// Up Bank's personal API (https://developer.up.com.au): one tap brings in new transactions from your
// Up accounts, through the same review as a statement file. Your personal access token is kept in
// this browser only (localStorage) — never in the app's data, a backup, or anywhere else — and is
// sent only to api.up.com.au. Up allows calls straight from a web page (CORS), so no server is needed.
const API = 'https://api.up.com.au/api/v1';
// Where they're kept in localStorage (the names of the slots, not the values)
const [TOKEN_SLOT, SINCE_SLOT] = ['budget-up-token', 'budget-up-since'];
/** The first refresh goes back this far; later ones from the last refresh (less a week, in case one was late to settle). */
export const FIRST_DAYS = 365;
const OVERLAP_DAYS = 7;
const MAX_PAGES = 60; // 6,000 transactions a refresh at most

export const upToken = () => { try { return localStorage.getItem(TOKEN_SLOT) || ''; } catch { return ''; } };
export function setUpToken(t) {
  try {
    if (t) localStorage.setItem(TOKEN_SLOT, t); else { localStorage.removeItem(TOKEN_SLOT); localStorage.removeItem(SINCE_SLOT); }
  } catch { /* private browsing: not remembered */ }
}
export const lastUpRefresh = () => { try { return localStorage.getItem(SINCE_SLOT) || ''; } catch { return ''; } };
const setLastRefresh = iso => { try { localStorage.setItem(SINCE_SLOT, iso); } catch { /* ignore */ } };

/** A friendly error for what went wrong talking to Up. */
class UpError extends Error {}

async function get(url, token) {
  let res;
  try {
    res = await fetch(url.startsWith('http') ? url : API + url, { headers: { Authorization: `Bearer ${token}` } });
  } catch {
    throw new UpError('Couldn’t reach Up. Check you’re online, then try again.');
  }
  if (res.status === 401) throw new UpError('Up didn’t accept that token. Make a new one at api.up.com.au and paste it in again.');
  if (res.status === 429) throw new UpError('Up asked to slow down. Try again in a minute.');
  if (!res.ok) throw new UpError(`Up said “${res.status} ${res.statusText}”. Try again later.`);
  return res.json();
}

/** Check a token works (Up's ping). */
export async function checkToken(token) {
  await get('/util/ping', token);
  return true;
}

/** Every page of a list, following links.next. */
async function all(path, token) {
  const out = [];
  let url = path;
  for (let i = 0; url && i < MAX_PAGES; i++) {
    const page = await get(url, token);
    out.push(...(page.data || []));
    url = page.links?.next || null;
  }
  return out;
}

/** A timestamp as the local calendar date it happened on. */
const localDate = ts => {
  const d = new Date(ts);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

/**
 * New settled transactions from Up, as one "statement" per account for the importer:
 *   [{ fileName, account (the name to import it under), balance: { amount, date }, rows }]
 * where rows are [date, amount, description]. `since` defaults to the last refresh.
 */
export async function fetchUp(token = upToken(), { now = new Date(), since = null } = {}) {
  if (!token) throw new UpError('Connect Up first.');
  const from = since || (() => {
    const last = lastUpRefresh();
    const d = last ? new Date(last) : new Date(now);
    d.setDate(d.getDate() - (last ? OVERLAP_DAYS : FIRST_DAYS));
    return d.toISOString();
  })();
  const accounts = await all('/accounts?page[size]=100', token);
  const txns = await all(`/transactions?filter[status]=SETTLED&filter[since]=${encodeURIComponent(from)}&page[size]=100`, token);
  const today = localDate(now);
  const files = accounts.map(a => {
    const mine = txns.filter(t => t.relationships?.account?.data?.id === a.id);
    return {
      fileName: `Up – ${a.attributes.displayName}`,
      account: `Up ${a.attributes.displayName}`,
      kind: a.attributes.accountType === 'SAVER' ? 'savings' : 'transaction',
      balance: { amount: Number(a.attributes.balance?.value), date: today },
      rows: mine.map(t => [localDate(t.attributes.createdAt), String(t.attributes.amount?.value ?? ''),
        (t.attributes.description || t.attributes.rawText || '').trim()]).filter(r => r[2] && Number(r[1]) !== 0),
    };
  });
  return { files, done: () => setLastRefresh(now.toISOString()) };
}

/** The importer's format for Up's rows: date, signed amount, description. */
export const UP_FORMAT = () => ({ bank: 'Up', hasHeader: false, date: 0, amount: 1, desc: 2, debit: -1, credit: -1, balance: -1, kind: 'bank', api: true });
