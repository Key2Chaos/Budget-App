// Payee groups, next steps (docs/DESIGN.md section 8): archiving payee groups and accounts, a payee
// and account for payments logged by hand, "Where it goes" by payee, account or method, and
// "Balance now" as the total of the accounts you choose. Made-up data.
import { test, expect, openEmpty, tab, row, card } from './helpers.mjs';

test.use({ locale: 'en-AU', timezoneId: 'Australia/Sydney' });

const base = { category: '', method: '', contractEnd: null, endsAtExpiry: false, endDate: null, notes: '', tags: [],
  variable: false, manual: false, share: 100, noticeDays: null, createdAt: '2026-01-01T00:00:00Z', updatedAt: '2026-01-01T00:00:00Z', payments: [] };
const pay = (id, date, amount, extra = {}) => ({ id, date, amount, due: null, note: '', ...extra });

async function seed(page) {
  await openEmpty(page);
  const groups = [
    { ...base, id: 'sal', type: 'income', name: 'Salary', category: 'Salary', frequency: 'fortnightly', startDate: '2026-01-02',
      prices: [{ from: '2026-01-02', amount: 2000, frequency: 'fortnightly' }] },
    { ...base, id: 'rent', name: 'Rent', category: 'Housing', method: 'Bank transfer', frequency: 'monthly', startDate: '2026-01-01',
      prices: [{ from: '2026-01-01', amount: 1500, frequency: 'monthly' }], payments: [pay('r1', '2026-11-01', 1500, { due: '2026-11-01' })] },
    { ...base, id: 'groc', name: 'Groceries', category: 'Groceries', frequency: 'irregular', startDate: '2026-01-01', variable: true, fromImport: true,
      prices: [{ from: '2026-01-01', amount: null, frequency: 'irregular' }], noForecast: true,
      payments: [
        pay('g1', '2026-11-03', 120, { source: 't1', account: 'Everyday', payee: 'WOOLWORTHS', method: 'Debit card', note: 'WOOLWORTHS 1234' }),
        pay('g2', '2026-11-10', 60, { source: 't2', account: 'Card', payee: 'COLES', method: 'Credit card', note: 'COLES 0456' }),
      ] },
    { ...base, id: 'gym', name: 'Gym', category: 'Health', method: 'Direct debit', frequency: 'monthly', startDate: '2025-06-05', endDate: '2026-06-05',
      prices: [{ from: '2025-06-05', amount: 35, frequency: 'monthly' }] },
  ];
  await page.evaluate(gs => new Promise((resolve, reject) => {
    const req = indexedDB.open('budget-pwa', 1);
    req.onsuccess = () => {
      const tx = req.result.transaction(['entries', 'settings'], 'readwrite');
      for (const g of gs) tx.objectStore('entries').put(g);
      tx.objectStore('settings').put({ currency: 'AUD', schemaVersion: 5, lastBackup: '2026-11-20T00:00:00Z', emptyGroupsSweep: 2,
        accounts: [
          { key: 'Everyday', name: 'Everyday', kind: 'transaction', balance: { amount: 1200, date: '2026-11-20' } },
          { key: 'Savings', name: 'Savings', kind: 'savings', balance: { amount: 5000, date: '2026-11-19' } },
          { key: 'Card', name: 'Card', kind: 'credit', balance: { amount: -300, date: '2026-11-20' } },
        ],
        payees: [{ id: 'p1', name: 'Woolworths', keys: ['WOOLWORTHS'], groupId: 'groc', rule: null },
          { id: 'p2', name: 'Coles', keys: ['COLES'], groupId: 'groc', rule: null }] }, 'settings');
      tx.oncomplete = resolve; tx.onerror = () => reject(tx.error);
    };
    req.onerror = () => reject(req.error);
  }), groups);
  await page.reload();
  await expect(page.locator('.summary')).toBeVisible();
}

const stored = page => page.evaluate(() => new Promise(resolve => {
  const req = indexedDB.open('budget-pwa', 1);
  req.onsuccess = () => {
    const tx = req.result.transaction(['entries', 'settings']);
    const out = {};
    tx.objectStore('entries').getAll().onsuccess = e => { out.entries = e.target.result; };
    tx.objectStore('settings').get('settings').onsuccess = e => { out.settings = e.target.result; };
    tx.oncomplete = () => resolve(out);
  };
}));

test('archive a payee group: hidden from the list and the picker, back with Unarchive', async ({ page }) => {
  await seed(page);
  await tab(page, 'entries');
  await row(page, 'Gym').click();
  await page.getByRole('button', { name: 'Archive payee group' }).click();
  await expect(page.locator('#toast')).toContainText('Gym archived');
  await expect(row(page, 'Gym')).toHaveCount(0);
  await page.getByRole('button', { name: 'Archived (1)' }).click();
  await expect(row(page, 'Gym')).toBeVisible();
  await expect(row(page, 'Rent')).toHaveCount(0);
  await expect(page.locator('.archived-note')).toContainText('still count');

  // not offered when moving a payment
  await tab(page, 'txns');
  await page.locator('.tx-name', { hasText: 'COLES' }).click();
  await page.locator('#payment [name=splitAmount]').fill('10');
  await page.locator('#payment [data-split]').click();
  await expect(page.locator('#picker')).toBeVisible();
  await expect(page.locator('#picker .pick-row', { hasText: 'Gym' })).toHaveCount(0);
  await expect(page.locator('#picker .pick-row', { hasText: 'Rent' })).toHaveCount(1);
  await page.locator('#picker [data-cancel]').click();
  await page.locator('#payment [data-close]').click();

  await tab(page, 'entries');
  await page.getByRole('button', { name: 'Archived (1)' }).click();
  await row(page, 'Gym').click();
  await page.getByRole('button', { name: 'Unarchive payee group' }).click();
  await expect(page.locator('#toast')).toContainText('Gym is back');
  await expect(page.getByRole('button', { name: /Archived/ })).toHaveCount(0);
  await expect(row(page, 'Gym')).toBeVisible();
});

test('archiving a payee group that is still running ends it today, with Undo', async ({ page }) => {
  await seed(page);
  await tab(page, 'entries');
  await row(page, 'Rent').click();
  await page.getByRole('button', { name: 'Archive payee group' }).click();
  expect(page.dialogs.at(-1)).toContain('still running, so it ends today');
  expect((await stored(page)).entries.find(e => e.id === 'rent')).toMatchObject({ archived: true, endDate: '2026-11-21' });
  await page.locator('#toast .toast-undo').click();
  await expect(row(page, 'Rent')).toBeVisible();
  expect((await stored(page)).entries.find(e => e.id === 'rent')).toMatchObject({ archived: false, endDate: null });
});

test('a payment logged by hand gets a payee and an account', async ({ page }) => {
  await seed(page);
  await tab(page, 'txns');
  await page.locator('.tx-name', { hasText: 'Rent' }).click();
  await expect(page.locator('#payment [name=account]')).toHaveValue('');
  await page.locator('#payment [name=payee]').fill('Ray White');
  await page.locator('#payment [name=account]').selectOption({ label: 'Everyday' });
  await page.locator('#payment [type=submit]').click();
  await expect(page.locator('#toast')).toContainText('Payment saved');
  const r = page.locator('.tx-table tbody tr', { has: page.locator('.tx-name', { hasText: 'Ray White' }) });
  await expect(r).toHaveCount(1);
  await expect(r.locator('.tx-acct')).toHaveText('Everyday');
  const { settings, entries } = await stored(page);
  expect(settings.payees.find(p => p.name === 'Ray White')).toMatchObject({ keys: ['hand:ray white'], groupId: 'rent' });
  expect(entries.find(e => e.id === 'rent').payments[0]).toMatchObject({ payee: 'hand:ray white', account: 'Everyday' });

  // an existing payee is reused, by your name for it
  await page.locator('.tx-name', { hasText: 'Ray White' }).click();
  await expect(page.locator('#payment [name=payee]')).toHaveValue('Ray White');
  await page.locator('#payment [name=payee]').fill('woolworths');
  await page.locator('#payment [type=submit]').click();
  expect((await stored(page)).entries.find(e => e.id === 'rent').payments[0].payee).toBe('WOOLWORTHS');
});

test('Where it goes by account, method and payee, and they open their payments', async ({ page }) => {
  await seed(page);
  const where = card(page, 'Where it goes');
  // Rent's figure this month, as the category breakdown counts it: the same total, shared out
  const rent = Number(await where.locator('.cat[data-value=Housing]').getAttribute('data-amount'));
  const rentText = '$' + rent.toLocaleString('en-AU', { minimumFractionDigits: 2 });
  await where.locator('[data-by=account]').click();
  await expect(where.locator('.cat', { hasText: 'Everyday' })).toContainText('$120.00');
  await expect(where.locator('.cat', { hasText: 'Card' })).toContainText('$60.00');
  await expect(where.locator('.cat', { hasText: 'By hand' })).toContainText(rentText);
  await where.locator('[data-by=method]').click();
  await expect(where.locator('.cat', { hasText: 'Credit card' })).toContainText('$60.00');
  await expect(where.locator('.cat', { hasText: 'Bank transfer' })).toContainText(rentText);
  await where.locator('[data-by=payee]').click();
  await expect(where.locator('.cat', { hasText: 'Woolworths' })).toContainText('$120.00');
  await where.locator('.cat', { hasText: 'Coles' }).click();
  await expect(page.locator('.tx-origin')).toContainText('Coles');
  await expect(page.locator('.tx-table tbody tr')).toHaveCount(1);
  await expect(page.locator('[data-tx=payee]')).toHaveValue('Coles');
});

test('Balance now as the total of chosen accounts; a closed account archived', async ({ page }) => {
  await seed(page);
  await tab(page, 'settings');
  await page.locator('[data-action=open-accounts]').click();
  await page.locator('#accounts [data-bal-acct=Everyday]').check();
  await page.locator('#accounts [data-bal-acct=Savings]').check();
  await expect(page.locator('#accounts')).toContainText('Balance now: $6,200.00, the total of 2 accounts');
  await page.locator('#accounts [data-archive-acct=Card]').click();
  await expect(page.locator('#accounts .acct-archived > summary')).toHaveText('Archived (1)');
  await page.locator('#accounts [data-close]').click();

  await tab(page, 'overview');
  const pd = card(page, 'Until payday');
  await expect(pd.locator('.balance-total')).toHaveText('$6,200.00');
  await expect(pd).toContainText('Everyday + Savings');
  await expect(pd.locator('#balance')).toHaveCount(0);

  // archiving an account takes it out of Balance now
  await tab(page, 'settings');
  await page.locator('[data-action=open-accounts]').click();
  await page.locator('#accounts [data-archive-acct=Savings]').click();
  await page.locator('#accounts [data-close]').click();
  await tab(page, 'overview');
  await expect(card(page, 'Until payday').locator('.balance-total')).toHaveText('$1,200.00');
});
