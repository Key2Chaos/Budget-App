// The layout on a computer: sidebar instead of the bottom tab bar, and cards in columns.
// Runs only in the desktop-chromium project (see playwright.config.mjs).
import { fileURLToPath } from 'node:url';
import { test, expect, openWithSample, tab, row, card, nameAccounts } from './helpers.mjs';

const box = loc => loc.boundingBox();
const noSideScroll = page => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
const shot = async (page, name) => {
  if (process.env.E2E_SHOTS) await page.screenshot({ path: `test-results/desktop-${name}.png`, fullPage: true });
};

test('the tabs are a sidebar on the left', async ({ page }) => {
  await openWithSample(page);
  const bar = await box(page.locator('.tabbar'));
  expect(bar.x).toBe(0);
  expect(bar.width).toBeLessThan(260);
  expect(bar.height).toBeGreaterThan(600);
  const [a, b] = await Promise.all(['overview', 'entries'].map(t => box(page.locator(`.tabbar [data-tab=${t}]`))));
  expect(b.y).toBeGreaterThan(a.y); // stacked, not side by side
  expect((await box(page.locator('#view'))).x).toBeGreaterThanOrEqual(bar.width);

  for (const t of ['overview', 'entries', 'settings']) {
    await tab(page, t);
    await expect(page.locator(`.tabbar [data-tab=${t}]`)).toHaveClass(/active/);
    expect(await noSideScroll(page)).toBe(true);
  }
});

test('Overview shows two columns and a chart that fits', async ({ page }) => {
  await openWithSample(page);
  const main = await box(page.locator('.ov-main'));
  const side = await box(page.locator('.ov-side'));
  expect(side.x).toBeGreaterThan(main.x + main.width - 1);
  expect(Math.abs(side.y - main.y)).toBeLessThan(2);
  // the summary and chart are on the left, upcoming payments on the right
  await expect(page.locator('.ov-main .summary')).toBeVisible();
  await expect(page.locator('.ov-main .chart-svg')).toBeVisible();
  await expect(page.locator('.ov-side', { has: page.locator('h3', { hasText: 'Next 14 days' }) })).toHaveCount(1);
  expect((await box(page.locator('.chart-svg'))).height).toBeLessThan(320);
  // the chart still answers a click
  const svg = page.locator('.chart-svg');
  const r = await box(svg);
  await page.mouse.click(r.x + 60, r.y + r.height / 2);
  await expect(page.locator('#readout .ro-month')).not.toBeEmpty();
  await shot(page, 'overview');
});

test('the phone layout comes back when the window is narrowed', async ({ page }) => {
  await openWithSample(page);
  await page.setViewportSize({ width: 390, height: 844 });
  const bar = await box(page.locator('.tabbar'));
  expect(bar.y + bar.height).toBeGreaterThan(830); // at the bottom again
  // cards are in one column, in the phone order: summary above the chart
  const summary = await box(page.locator('.summary'));
  const chart = await box(card(page, 'Over time'));
  expect(Math.abs(summary.x - chart.x)).toBeLessThan(2);
  expect(chart.y).toBeGreaterThan(summary.y);
  expect(await noSideScroll(page)).toBe(true);
});

test('Groups and Settings use the width', async ({ page }) => {
  await openWithSample(page);
  await tab(page, 'entries');
  const seg = await box(page.locator('.toolbar .seg'));
  const search = await box(page.locator('#search'));
  expect(Math.abs(seg.y - search.y)).toBeLessThan(8); // on one row
  await page.locator('#search').fill('netf');
  await expect(page.locator('#search')).toBeFocused();
  await page.locator('#search').fill('');
  await shot(page, 'groups');

  await tab(page, 'settings');
  // Settings draws after an async storage check, so wait for its sections before measuring
  await expect(page.locator('.set-cols > .sec').first()).toBeVisible();
  const xs = await page.locator('.set-cols > .sec').evaluateAll(els => els.map(e => Math.round(e.getBoundingClientRect().x)));
  expect(new Set(xs).size).toBe(2);
  await shot(page, 'settings');
});

test('the edit sheet is wider, and opens from a click', async ({ page }) => {
  await openWithSample(page);
  // from the Overview, a payee group is a pop-up (from the Payee groups table, a side panel)
  await card(page, 'Next 14 days').locator('[data-action=edit]', { hasText: 'Netflix' }).click();
  await expect(page.locator('#sheet[open]')).toHaveCount(1);
  expect(await page.locator('#sheet').evaluate(d => d.matches(':modal'))).toBe(true);
  const sheet = await box(page.locator('#sheet[open]'));
  expect(sheet.width).toBeGreaterThan(600);
  expect(sheet.width).toBeLessThanOrEqual(720);
  await shot(page, 'sheet');
});

test('Transactions: a table with columns that sort, opened from the Overview', async ({ page }) => {
  await openWithSample(page);
  await tab(page, 'settings');
  await page.locator('#bankFile').setInputFiles(fileURLToPath(new URL('../fixtures/bank/commbank-credit-card.csv', import.meta.url)));
  await nameAccounts(page);
  await page.locator('#import .sheet-head [data-apply]').click();
  await expect(page.locator('#toast')).toContainText('Logged');

  // Where it goes → the category's payments, with the breakdown open above the table
  await tab(page, 'overview');
  await card(page, 'Where it goes').locator('button.cat', { hasText: 'Subscriptions' }).click();
  await expect(page.locator('.tabbar [data-tab=txns]')).toHaveClass(/active/);
  await expect(page.locator('.tx-groups[open]')).toBeVisible();
  await shot(page, 'transactions-drill');

  await page.getByRole('button', { name: 'Clear filters' }).click();
  for (const h of ['Date', 'Payee', 'Payee group', 'Category', 'Account', 'Method', 'Amount']) {
    await expect(page.locator('.tx-table thead th button', { hasText: new RegExp(`^${h}[▲▼]?$`) })).toBeVisible();
  }
  await expect(page.locator('[data-tx=sortby]')).toBeHidden(); // the headings sort instead
  expect(await noSideScroll(page)).toBe(true);
  // a heading sorts; clicking again turns it round
  const head = page.locator('.tx-table th.tx-payee');
  await head.locator('button').click();
  await expect(head).toHaveAttribute('aria-sort', 'ascending');
  const names = await page.locator('.tx-table tbody .tx-name').allTextContents();
  expect(names).toEqual([...names].sort((a, b) => a.toLowerCase().localeCompare(b.toLowerCase())));
  await head.locator('button').click();
  await expect(head).toHaveAttribute('aria-sort', 'descending');
  // the filters sit on one row
  const ys = await page.locator('.tx-filters label:visible').evaluateAll(els => els.map(e => Math.round(e.getBoundingClientRect().y)));
  expect(new Set(ys).size).toBe(1);
  await page.locator('.tx-table tbody tr').nth(1).locator('input[type=checkbox]').check();
  await shot(page, 'transactions');
});

test('Payee groups: a table whose headings sort, biggest a month first', async ({ page }) => {
  await openWithSample(page);
  await tab(page, 'entries');
  await expect(page.locator('#view .row')).toHaveCount(0); // no phone list
  const names = () => page.locator('.g-table tbody .g-open').allTextContents();
  const head = name => page.locator(`.g-table th.${name}`);
  // biggest a month first: Salary (+2,950), then Rent (505)
  await expect(head('g-per')).toHaveAttribute('aria-sort', 'descending');
  expect((await names()).slice(0, 2)).toEqual(['Salary', 'Rent']);
  // ended and one-off groups have nothing a month, so they're last
  expect((await names()).slice(-2).sort()).toEqual(['Freelance design job', 'Gym']);

  await head('g-name').locator('button').click();
  await expect(head('g-name')).toHaveAttribute('aria-sort', 'ascending');
  const az = await names();
  expect(az).toEqual([...az].sort((a, b) => a.toLowerCase().localeCompare(b.toLowerCase())));
  await head('g-name').locator('button').click();
  await expect(head('g-name')).toHaveAttribute('aria-sort', 'descending');

  // next due: soonest first, with no date (ended, one-off gone by) at the bottom
  await head('g-next').locator('button').click();
  await expect(head('g-next')).toHaveAttribute('aria-sort', 'ascending');
  expect((await names())[0]).toBe('Groceries'); // weekly, 23 Nov
  expect(await page.locator('.g-table tbody tr').last().locator('.g-next').textContent()).toBe('—');

  // search and the type filter still apply; the per-year heading follows the Overview's switch
  await page.locator('#search').fill('netf');
  await expect(page.locator('#search')).toBeFocused();
  expect(await names()).toEqual(['Netflix']);
  await page.locator('#search').fill('');
  await tab(page, 'overview');
  await page.locator('.summary [data-period=year]').click();
  await tab(page, 'entries');
  await expect(head('g-per')).toContainText('A year');
  expect(await noSideScroll(page)).toBe(true);
  await shot(page, 'groups-table');
});

test('Payees and Accounts are in the sidebar on a computer, and not on a phone', async ({ page }) => {
  await openWithSample(page);
  await page.locator('.tabbar [data-tab=payees]').click();
  await expect(page.locator('#title')).toHaveText('Payees');
  await page.locator('.tabbar [data-tab=accounts]').click();
  await expect(page.locator('#title')).toHaveText('Accounts');
  await expect(page.locator('#view')).toContainText('No accounts yet');
  await tab(page, 'overview'); // (narrowing on the Payees page opens the Payees sheet: see below)
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.locator('.tabbar [data-tab=payees]')).toBeHidden();
  await tab(page, 'entries');
  await expect(row(page, 'Netflix')).toBeVisible(); // the phone list is back
});

/** The sample data plus the card statement, imported as offered. */
async function withCardStatement(page) {
  await openWithSample(page);
  await tab(page, 'settings');
  await page.locator('#bankFile').setInputFiles(fileURLToPath(new URL('../fixtures/bank/commbank-credit-card.csv', import.meta.url)));
  await nameAccounts(page);
  await page.locator('#import .sheet-head [data-apply]').click();
  await expect(page.locator('#toast')).toContainText('Logged');
}

test('Undo after putting payees in a new payee group puts everything back', async ({ page }) => {
  await withCardStatement(page);
  await page.locator('.tabbar [data-tab=payees]').click();
  const prow = name => page.locator('.p-table tbody tr', { has: page.locator('.g-open', { hasText: name }) });
  const where = await prow('Disney Plus').locator('.p-where').textContent();
  await prow('Disney Plus').locator('input[type=checkbox]').check();
  await prow('Google One').locator('input[type=checkbox]').check();
  await page.getByRole('button', { name: 'Put in payee group…' }).click();
  await page.locator('#picker .pick-search').fill('Streaming and storage');
  await page.locator('#picker').getByRole('button', { name: /Create “Streaming and storage”/ }).click();
  await expect(page.locator('#toast')).toContainText('6 payments moved');
  await page.keyboard.press('Control+z');
  await expect(page.locator('#toast')).toContainText('2 payees back where they were');
  await expect(prow('Disney Plus').locator('.p-where')).toHaveText(where);
  await expect(page.locator('.tx-bulk')).toContainText('2 selected · 6 payments');
  // the new group has gone, and the ones the move emptied are back
  await tab(page, 'entries');
  await expect(page.locator('.g-table .g-open', { hasText: 'Streaming and storage' })).toHaveCount(0);
  await expect(page.locator('.g-table .g-open', { hasText: /^Disney Plus$/ })).toHaveCount(1);
});

test('Payees page: a table to sort, and several payees put in a payee group at once', async ({ page }) => {
  await withCardStatement(page);
  await page.locator('.tabbar [data-tab=payees]').click();
  await expect(page.locator('.tabbar [data-tab=payees]')).toHaveClass(/active/);
  const prow = name => page.locator('.p-table tbody tr', { has: page.locator('.g-open', { hasText: name }) });
  const names = () => page.locator('.p-table tbody .g-open').allTextContents();
  // most payments first: Disney Plus and Google One (3 each)
  expect((await names()).slice(0, 2).sort()).toEqual(['Disney Plus', 'Google One']);
  await expect(prow('Disney Plus').locator('.p-total')).toHaveText('−$41.97'.replace('$', '£'));
  await page.locator('.p-table th.p-total button').click();
  expect((await names())[0]).toBe('Aami Insurance'); // the biggest total
  await page.locator('.p-table th.p-name button').click();
  const az = await names();
  expect(az).toEqual([...az].sort((a, b) => a.toLowerCase().localeCompare(b.toLowerCase())));
  await shot(page, 'payees');

  // tick two (ticking doesn't open the payee) and put them in a new payee group
  await prow('Disney Plus').locator('input[type=checkbox]').check();
  await prow('Google One').locator('input[type=checkbox]').check();
  await expect(page.locator('#sheet[open]')).toHaveCount(0);
  await expect(page.locator('.tx-bulk')).toContainText('2 selected · 6 payments');
  await page.getByRole('button', { name: 'Put in payee group…' }).click();
  await page.locator('#picker .pick-search').fill('Streaming and storage');
  await page.locator('#picker').getByRole('button', { name: /Create “Streaming and storage”/ }).click();
  await expect(page.locator('#toast')).toContainText('2 payees → Streaming and storage · 6 payments moved');
  await expect(prow('Disney Plus').locator('.p-where')).toHaveText('Streaming and storage');
  await expect(prow('Google One').locator('.p-where')).toHaveText('Streaming and storage');
  // the groups each had to themselves were made by the import, so they've gone
  await tab(page, 'entries');
  await expect(page.locator('.g-table .g-open', { hasText: /^Disney Plus$/ })).toHaveCount(0);
  await expect(page.locator('.g-table .g-open', { hasText: 'Streaming and storage' })).toHaveCount(1);

  // always ignore, from the filter of ungrouped ones; then a payee opens its sheet, with no "‹ Payees"
  await page.locator('.tabbar [data-tab=payees]').click();
  await page.locator('#pSearch').fill('kmart');
  await expect(page.locator('#pSearch')).toBeFocused();
  await page.locator('[data-psel-all]').check();
  await page.getByRole('button', { name: 'Always ignore' }).click();
  await expect(page.locator('#toast')).toContainText('always ignored from the next import');
  await expect(prow('Kmart').locator('.p-where')).toHaveText('Always ignored');
  await page.locator('.toolbar [data-filter=rules]').click();
  expect(await names()).toEqual(['Kmart Bondi']);
  await prow('Kmart').locator('.p-last').click();
  await expect(page.locator('#sheet[open] h2')).toHaveText('Kmart Bondi');
  await expect(page.locator('#sheet [data-back]')).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(page.locator('#sheet[open]')).toHaveCount(0);

  // narrowing to phone size swaps the page for the Payees sheet in Settings
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.locator('#title')).toHaveText('Settings');
  await expect(page.locator('#sheet[open] h2')).toHaveText('Payees');
});

test('Accounts page: figures per account, its type, and its payments on the Transactions tab', async ({ page }) => {
  await withCardStatement(page);
  await page.locator('.tabbar [data-tab=accounts]').click();
  await expect(page.locator('.tabbar [data-tab=accounts]')).toHaveClass(/active/);
  const acct = page.locator('.a-table tbody tr').first();
  const name = (await acct.locator('.a-name .g-open').textContent()).trim();
  await expect(acct.locator('.a-count')).toHaveText('13');
  await expect(acct.locator('.a-out')).toHaveText('−£137.32'); // November's card payments: 56 + 23.40 + 18.95 + 11.99 + 12.99 + 13.99
  await expect(acct.locator('.a-last')).toHaveText('18 Nov');
  await shot(page, 'accounts');

  // its type changes in place
  await acct.locator('select').selectOption('credit');
  await expect(page.locator('#toast')).toContainText(`${name}: Credit card`);

  // rename (the prompt is answered with the new name)
  page.answers.push('Everyday card');
  await acct.getByRole('button', { name: /^Rename/ }).click();
  await expect(acct.locator('.a-name .g-open')).toHaveText('Everyday card');
  await expect(acct.locator('.a-name .tx-note')).toContainText('imported as');

  // its payments, on the Transactions tab, and back
  await acct.locator('.a-name .g-open').click();
  await expect(page.locator('#title')).toHaveText('Transactions');
  await expect(page.locator('[data-tx=account]')).toHaveValue('Everyday card');
  await expect(page.locator('.tx-table tbody tr')).toHaveCount(13);
  await page.getByRole('button', { name: '‹ Accounts' }).click();
  await expect(page.locator('#title')).toHaveText('Accounts');

  // narrowing to phone size swaps the page for the Accounts sheet in Settings
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.locator('#title')).toHaveText('Settings');
  await expect(page.locator('#sheet[open] h2')).toHaveText('Accounts');
});

test('keyboard shortcuts: tabs, search, a new payee group, the list, and Ctrl Z to undo a delete', async ({ page }) => {
  await openWithSample(page);
  await page.keyboard.press('2');
  await expect(page.locator('#title')).toHaveText('Payee groups');
  await page.keyboard.press('/');
  await expect(page.locator('#search')).toBeFocused();
  await page.keyboard.type('3n'); // typing in a box isn't a shortcut
  await expect(page.locator('#search')).toHaveValue('3n');
  await expect(page.locator('#title')).toHaveText('Payee groups');
  await page.locator('#search').fill('');
  await page.locator('#title').click(); // out of the box

  // "/" from the Overview searches Transactions
  await page.keyboard.press('1');
  await expect(page.locator('#title')).toHaveText('Overview');
  await page.keyboard.press('/');
  await expect(page.locator('#title')).toHaveText('Transactions');
  await expect(page.locator('#txSearch')).toBeFocused();
  await page.locator('#title').click();
  await page.keyboard.press('5');
  await expect(page.locator('#title')).toHaveText('Payees');
  await page.keyboard.press('6');
  await expect(page.locator('#title')).toHaveText('Accounts');

  await page.keyboard.press('n');
  await expect(page.locator('#sheet[open] h2')).toHaveText('New payee group');
  await page.keyboard.press('1'); // not while a sheet is open
  await page.keyboard.press('Escape');
  await expect(page.locator('#sheet[open]')).toHaveCount(0);
  await expect(page.locator('#title')).toHaveText('Accounts');

  await page.keyboard.press('?');
  await expect(page.locator('#sheet[open] h2')).toHaveText('Keyboard shortcuts');
  await expect(page.locator('#keys')).toContainText('New payee group');
  await shot(page, 'shortcuts');
  await page.keyboard.press('Escape');
  await expect(page.locator('#sheet[open]')).toHaveCount(0);
  await page.locator('#keysBtn').click();
  await expect(page.locator('#sheet[open] h2')).toHaveText('Keyboard shortcuts');
  await page.locator('#keys [data-close]').click();

  // delete a payee group, then Ctrl Z
  await page.keyboard.press('2');
  await page.locator('.g-table tbody tr', { hasText: 'Spotify' }).click();
  await page.locator('[data-delete]').click();
  await expect(page.locator('#toast')).toContainText('Deleted “Spotify”');
  await expect(page.locator('.g-table tbody tr', { hasText: 'Spotify' })).toHaveCount(0);
  await page.keyboard.press('Control+z');
  await expect(page.locator('#toast')).toContainText('“Spotify” is back');
  await expect(page.locator('.g-table tbody tr', { hasText: 'Spotify' })).toHaveCount(1);
});

test('Esc clears the ticked rows on Transactions', async ({ page }) => {
  await openWithSample(page);
  await page.keyboard.press('3');
  await page.locator('.tx-table tbody tr').first().locator('input[type=checkbox]').check();
  await expect(page.locator('.tx-bulk')).toContainText('1 selected');
  await page.locator('#title').click();
  await page.keyboard.press('Escape');
  await expect(page.locator('.tx-bulk')).toHaveCount(0);
});

/** Drop files on the page, as if dragged from the desktop. */
async function dropFiles(page, files) {
  const dt = await page.evaluateHandle(fs => {
    const d = new DataTransfer();
    for (const f of fs) d.items.add(new File([f.text], f.name, { type: f.type }));
    return d;
  }, files);
  await page.dispatchEvent('#view', 'dragenter', { dataTransfer: dt });
  await expect(page.locator('#dropZone')).toBeVisible();
  await page.dispatchEvent('#view', 'dragover', { dataTransfer: dt });
  await page.dispatchEvent('#view', 'drop', { dataTransfer: dt });
  await expect(page.locator('#dropZone')).toBeHidden();
}

test('a bank statement dropped anywhere is imported', async ({ page }) => {
  const { readFile } = await import('node:fs/promises');
  const csv = await readFile(new URL('../fixtures/bank/commbank-credit-card.csv', import.meta.url), 'utf8');
  await openWithSample(page);
  await page.keyboard.press('3');
  await dropFiles(page, [{ name: 'card.csv', type: 'text/csv', text: csv }]);
  await expect(page.locator('#import')).toBeVisible();
  await nameAccounts(page);
  await page.locator('#import .sheet-head [data-apply]').click();
  await expect(page.locator('#toast')).toContainText('Logged');

  // not a statement: says so
  await dropFiles(page, [{ name: 'notes.csv', type: 'text/csv', text: 'hello world' }]);
  await expect.poll(() => page.dialogs.at(-1)).toContain('wasn’t recognised as a bank statement');
  // a statement and a backup together: one or the other
  await dropFiles(page, [{ name: 'card.csv', type: 'text/csv', text: csv }, { name: 'b.json', type: 'application/json', text: '{}' }]);
  await expect.poll(() => page.dialogs.at(-1)).toContain('not both at once');
});

test('the chart shows a month’s figures under the mouse, before any click', async ({ page }) => {
  await openWithSample(page);
  const svg = page.locator('.ov-main .chart-svg');
  const r = await box(svg);
  const before = await page.locator('#readout .ro-month').textContent();
  await page.mouse.move(r.x + r.width * 0.3, r.y + r.height / 2);
  const tip = page.locator('.ov-main .c-tip');
  await expect(tip).toHaveClass(/show/);
  await expect(tip).toContainText('Income');
  await expect(tip).toContainText('Expenses');
  await expect(tip).toContainText('Net');
  await expect(page.locator('.ov-main .c-hv')).toHaveAttribute('visibility', 'visible');
  await expect(page.locator('#readout .ro-month')).toHaveText(before); // hovering doesn't move the pinned month
  if (process.env.E2E_SHOTS) await page.locator('.ov-main .chart').screenshot({ path: 'test-results/desktop-chart-hover.png' });
  // the forecast end says so, and the tip flips to the left of the line
  await page.mouse.move(r.x + r.width * 0.97, r.y + r.height / 2);
  await expect(tip).toContainText('forecast');
  const t = await box(tip);
  expect(t.x + t.width).toBeLessThan(r.x + r.width * 0.97);
  // a click pins that month below, as before
  await page.mouse.down(); await page.mouse.up();
  await expect(page.locator('#readout .ro-month')).toContainText('(forecast)');
  await page.mouse.move(r.x + r.width / 2, r.y - 40); // off the chart
  await expect(tip).not.toHaveClass(/show/);
  await expect(page.locator('.ov-main .c-hv')).toHaveAttribute('visibility', 'hidden');

  // a payee group's chart does the same, with its one line
  await tab(page, 'entries');
  await page.locator('.g-table tbody tr', { hasText: 'Spotify' }).click();
  const g = page.locator('#sheet .chart-svg');
  await expect(g).toBeVisible();
  const gr = await box(g);
  await page.mouse.move(gr.x + gr.width * 0.4, gr.y + gr.height / 2);
  await expect(page.locator('#sheet .c-tip')).toContainText('Expenses');
  await expect(page.locator('#sheet .c-tip')).not.toContainText('Net');
});

test('a sheet opened straight after another closes stays open, with its contents', async ({ page }) => {
  await openWithSample(page);
  for (let i = 0; i < 3; i++) {
    await page.keyboard.press('n');
    await expect(page.locator('#sheet[open] h2')).toHaveText('New payee group');
    // no wait in between: the first sheet's close event comes after the second has opened
    await page.keyboard.press('Escape');
    await page.keyboard.press('?');
    await expect(page.locator('#sheet[open] h2')).toHaveText('Keyboard shortcuts');
    await page.keyboard.press('Escape');
    await expect(page.locator('#sheet[open]')).toHaveCount(0);
  }
});

test('Payee groups: a group opens in a side panel beside the table, and arrow keys move through them', async ({ page }) => {
  await openWithSample(page);
  await tab(page, 'entries');
  const rowOf = name => page.locator('.g-table tbody tr', { has: page.locator('.g-open', { hasText: new RegExp(`^${name}$`) }) });
  const ids = await page.locator('.g-table tbody tr[data-id]').evaluateAll(trs => trs.map(t => t.dataset.id));
  const names = await page.locator('.g-table tbody .g-open').allTextContents();
  await rowOf(names[0]).locator('.g-sched').click();
  const panel = page.locator('#sheet.panel[open]');
  await expect(panel).toHaveCount(1);
  expect(await page.locator('#sheet').evaluate(d => d.matches(':modal'))).toBe(false);
  await expect(panel.locator('[name=name]')).toHaveValue(names[0]);
  await expect(rowOf(names[0])).toHaveClass(/open/);
  // beside the table, which still works: no overlap, and no sideways scrolling
  await page.waitForTimeout(300); // it slides in
  const p = await box(panel), t = await box(page.locator('.g-table'));
  expect(p.x).toBeGreaterThanOrEqual(t.x + t.width - 1);
  expect(p.x + p.width).toBeLessThanOrEqual(1281);
  expect(await noSideScroll(page)).toBe(true);
  await shot(page, 'side-panel');

  // the table's rows open the next one in the same panel, on the same page
  await panel.locator('[data-page=transactions]').click();
  await rowOf(names[2]).click();
  await expect(panel.locator('[name=name]')).toHaveValue(names[2]);
  await expect(panel.locator('[data-page=transactions]')).toHaveClass(/on/);
  await expect(rowOf(names[2])).toHaveClass(/open/);
  await expect(rowOf(names[0])).not.toHaveClass(/open/);

  // ↑ and ↓ step through the table (not while typing)
  await panel.locator('h2').click();
  await page.keyboard.press('ArrowDown');
  await expect(panel.locator('[name=name]')).toHaveValue(names[3]);
  await page.keyboard.press('ArrowUp');
  await page.keyboard.press('ArrowUp');
  await expect(panel.locator('[name=name]')).toHaveValue(names[1]);
  expect(await page.locator('#sheet').getAttribute('data-entry')).toBe(ids[1]);

  // unsaved changes: asked before they're dropped; keeping them stays put
  await panel.locator('[data-page=summary]').click();
  await panel.locator('[name=name]').fill('Changed name');
  page.answers.push(false);
  await panel.locator('h2').click();
  await page.keyboard.press('ArrowDown');
  await expect.poll(() => page.dialogs.at(-1)).toContain(`Discard your changes to “${names[1]}”?`);
  await expect(panel.locator('[name=name]')).toHaveValue('Changed name');
  await rowOf(names[4]).click(); // this time, yes
  await expect(panel.locator('[name=name]')).toHaveValue(names[4]);

  // saving works from the panel
  await panel.locator('[name=name]').fill(`${names[4]} (edited)`);
  await panel.locator('button[type=submit]').click();
  await expect(page.locator('.g-table .g-open', { hasText: `${names[4]} (edited)` })).toHaveCount(1);

  // Esc shuts it, even from a box in it, and the table gets its width back
  await rowOf(names[0]).click();
  await panel.locator('[name=name]').focus();
  await page.keyboard.press('Escape');
  await expect(page.locator('#sheet[open]')).toHaveCount(0);
  await expect(page.locator('.g-table tbody tr.open')).toHaveCount(0);
  await expect(page.locator('.g-table th.g-last')).toBeVisible();
});

test('the side panel gives way: a pop-up, another tab, or a narrower window', async ({ page }) => {
  await openWithSample(page);
  await tab(page, 'entries');
  await page.locator('.g-table tbody tr').first().click();
  await expect(page.locator('#sheet.panel[open]')).toHaveCount(1);
  // a pop-up (here: a new payee group) takes over the sheet as a pop-up
  await page.locator('#addBtn').click();
  await expect(page.locator('#sheet[open] h2')).toHaveText('New payee group');
  expect(await page.locator('#sheet').evaluate(d => d.matches(':modal') && !d.classList.contains('panel'))).toBe(true);
  await page.keyboard.press('Escape');
  await expect(page.locator('#sheet[open]')).toHaveCount(0);

  // another tab: the panel shuts
  await page.locator('.g-table tbody tr').first().click();
  await expect(page.locator('#sheet.panel[open]')).toHaveCount(1);
  await page.locator('.tabbar [data-tab=overview]').click();
  await expect(page.locator('#sheet[open]')).toHaveCount(0);
  expect(await page.evaluate(() => document.body.classList.contains('panel-open'))).toBe(false);

  // a narrower window: it becomes a pop-up, still open
  await tab(page, 'entries');
  await page.locator('.g-table tbody tr').first().click();
  await page.setViewportSize({ width: 1000, height: 800 });
  await expect(page.locator('#sheet.panel')).toHaveCount(0);
  await expect(page.locator('#sheet[open]')).toHaveCount(1);
  expect(await page.locator('#sheet').evaluate(d => d.matches(':modal'))).toBe(true);
  await expect(page.locator('#sheet [name=name]')).not.toHaveValue('');
});

test('Payee groups: edit a category, an amount or tags in place, with Undo; the side panel follows', async ({ page }) => {
  await openWithSample(page);
  await tab(page, 'entries');
  const rowOf = name => page.locator('.g-table tbody tr', { has: page.locator('.g-open', { hasText: new RegExp(`^${name}$`) }) });
  const netflix = rowOf('Netflix');
  const input = page.locator('.g-table .cell-input');
  const toast = page.locator('#toast');

  // Category: snaps to an existing spelling; Undo puts it back
  await netflix.locator('.g-cat .cell-edit').click();
  await expect(input).toBeFocused();
  await expect(page.locator('#sheet[open]')).toHaveCount(0);                 // editing, not opening the group
  await input.fill('health');
  await input.press('Enter');
  await expect(toast).toContainText('Netflix: category Health');
  await expect(netflix.locator('.g-cat')).toHaveText('Health');
  await toast.getByRole('button', { name: 'Undo' }).click();
  await expect(toast).toContainText('Netflix put back as it was');
  await expect(netflix.locator('.g-cat')).toHaveText('Subscriptions');

  // Esc leaves it as it was
  await netflix.locator('.g-cat .cell-edit').click();
  await input.fill('Something else');
  await input.press('Escape');
  await expect(input).toHaveCount(0);
  await expect(netflix.locator('.g-cat')).toHaveText('Subscriptions');

  // Amount: not an amount is refused; a new one changes from today (earlier months keep theirs)
  await netflix.locator('.g-amt .cell-edit').click();
  await input.fill('lots');
  await input.press('Enter');
  await expect(toast).toContainText('That doesn’t look like an amount.');
  await input.fill('24.99');
  await input.press('Enter');
  await expect(toast).toContainText(/Netflix: .24\.99 monthly from today/);
  await expect(netflix.locator('.g-amt')).toContainText('24.99');
  // changed again the same day: that new amount is corrected, not a second change added
  await netflix.locator('.g-amt .cell-edit').click();
  await input.fill('25.99');
  await input.press('Enter');
  await expect(toast).toHaveText(/^Netflix: .25\.99 monthly\s*Undo$/);
  await shot(page, 'edit-in-place');

  // Tags, typed with or without #
  await netflix.locator('.g-name .cell-edit').click();
  await input.fill('#Kids shared');
  await input.press('Enter');
  await expect(toast).toContainText('Netflix: #kids #shared');
  await expect(netflix.locator('.g-name .chip')).toHaveText(['#kids', '#shared']);

  // With the group open in the side panel, the panel shows the change
  await netflix.locator('.g-sched').click();
  const panel = page.locator('#sheet.panel[open]');
  await expect(panel.locator('[name=name]')).toHaveValue('Netflix');
  await netflix.locator('.g-cat .cell-edit').click();
  await input.fill('Entertainment');
  await input.press('Enter');
  await expect(panel.locator('[name=category]')).toHaveValue('Entertainment');
  // …but not while it has changes you haven't saved
  await panel.locator('[name=name]').fill('Netflix Premium');
  await netflix.locator('.g-cat .cell-edit').click();
  await expect(toast).toContainText('Save or cancel your changes to Netflix first');
  await expect(input).toHaveCount(0);
});
