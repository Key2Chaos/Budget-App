// The Transactions tab: every payment in one table (search, filters, sorting, moving several at
// once), and the Overview's figures opening it already filtered. Made-up data.
import { fileURLToPath } from 'node:url';
import { test, expect, openWithSample, tab, card, nameAccounts, expectNoHorizontalScroll } from './helpers.mjs';

test.use({ locale: 'en-AU', timezoneId: 'Australia/Sydney' });
const csv = name => fileURLToPath(new URL(`../fixtures/bank/${name}`, import.meta.url));
const rows = page => page.locator('.tx-table tbody tr');
const txRow = (page, text) => page.locator('.tx-table tbody tr', { hasText: text });
const picker = page => page.locator('#picker');
const shot = async (page, name) => {
  if (process.env.E2E_SHOTS) await page.screenshot({ path: `test-results/phone-${name}.png`, fullPage: true });
};

/** The sample data plus a card statement, imported as offered. */
async function withCardStatement(page) {
  await openWithSample(page);
  await tab(page, 'settings');
  await page.locator('#bankFile').setInputFiles(csv('commbank-credit-card.csv'));
  await expect(page.locator('#import')).toBeVisible();
  await nameAccounts(page);
  await page.locator('#import .sheet-head [data-apply]').click();
  await expect(page.locator('#toast')).toContainText('Logged');
  await tab(page, 'txns');
  await expect(page.locator('#title')).toHaveText('Transactions');
}

test('every payment in one table: search, sort and filter', async ({ page }) => {
  await withCardStatement(page);
  const all = await rows(page).count();
  expect(all).toBeGreaterThan(10);
  await expect(page.locator('.tx-sum')).toContainText(`${all} payments`);

  // newest first (the card repayment on 20 Nov is a transfer, not a payment), then sorted by amount
  await expect(rows(page).first().locator('.tx-date')).toHaveText(/^Wed,? 18 Nov$/);
  await expect(page.locator('.tx-table')).not.toContainText('PAYMENT RECEIVED');
  // on a phone the filters fold away until asked for
  await expect(page.locator('[data-tx=sortby]')).toBeHidden();
  await page.getByRole('button', { name: /^Filters & sort/ }).click();
  // (a phone has a Sort menu; a computer's column headings sort — see desktop.spec.mjs)
  await page.locator('[data-tx=sortby]').selectOption('amount:1');
  const amounts = await page.locator('.tx-table tbody .tx-amt').evaluateAll(els =>
    els.map(e => Number(e.firstChild.textContent.replace(/[^\d.−-]/g, '').replace('−', '-'))));
  expect(amounts).toEqual([...amounts].sort((a, b) => a - b)); // biggest money out first

  // search keeps the cursor in the box
  await page.locator('#txSearch').fill('netflix');
  await expect(page.locator('#txSearch')).toBeFocused();
  await expect(rows(page)).toHaveCount(2);
  await expect(page.locator('.tx-sum')).toContainText('Out $25.98');

  // a filter, and clearing them all
  await page.locator('#txSearch').fill('');
  await page.locator('[data-tx=period]').selectOption('month');
  const nov = await rows(page).count();
  expect(nov).toBeLessThan(all);
  await expect(page.locator('.tx-date', { hasText: 'Oct' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Clear filters' }).click();
  await expect(rows(page)).toHaveCount(all);

  // the group's name opens the group
  await txRow(page, 'Kmart').locator('.tx-group button').click();
  await expect(page.locator('#sheet[open]')).toBeVisible();
});

test('select several payments and move them to another payee group', async ({ page }) => {
  await withCardStatement(page);
  await page.locator('#txSearch').fill('disney');
  await expect(rows(page)).toHaveCount(3);
  await page.locator('[data-sel-all]').check();
  await expect(page.locator('.tx-bulk')).toContainText('3 selected');
  await expect(page.locator('.tx-bulk')).toContainText('−$41.97');
  await page.locator('.tx-bulk').getByRole('button', { name: 'Move to…' }).click();
  await expect(picker(page)).toBeVisible();
  await picker(page).locator('.pick-search').fill('Netflix');
  await picker(page).locator('[data-pick]', { hasText: 'Netflix' }).first().click();
  await expect(page.locator('#toast')).toContainText('Moved 3 payments to Netflix');
  await expect(page.locator('.tx-bulk')).toHaveCount(0);
  await expect(rows(page).locator('.tx-group')).toHaveText(['Netflix', 'Netflix', 'Netflix']);
  await shot(page, 'transactions');

  // Undo puts them back where they were, still ticked
  await page.locator('#toast').getByRole('button', { name: 'Undo' }).click();
  await expect(page.locator('#toast')).toContainText('Moved 3 payments back');
  await expect(rows(page).locator('.tx-group')).toHaveText(['Disney Plus', 'Disney Plus', 'Disney Plus']);
  await expect(page.locator('.tx-bulk')).toContainText('3 selected');
});

test('tag single payments: they show, filter and count on the Overview; untag, Undo, and delete the tag', async ({ page }) => {
  await withCardStatement(page);
  await page.locator('#txSearch').fill('disney');
  await expect(rows(page)).toHaveCount(3);
  await rows(page).first().locator('[data-sel]').check(); // newest: 3 Nov
  await page.locator('.tx-bulk').getByRole('button', { name: 'Tag…' }).click();
  await expect(page.locator('#payTags h2')).toHaveText('Tag 1 payment');
  await page.locator('#payTagNew').fill('Holiday');
  await page.keyboard.press('Enter');
  await expect(page.locator('#payTags [data-tag=holiday]')).toBeChecked();
  await page.locator('#payTags [type=submit]').click();
  await expect(page.locator('#toast')).toContainText('#holiday on 1 payment');
  await expect(rows(page).first().locator('.row-tags')).toHaveText('#holiday');
  await expect(rows(page).nth(1).locator('.row-tags')).toHaveCount(0);

  // search finds it by its tag, and the tag filter shows just it (not the rest of its payee group)
  await page.locator('#txSearch').fill('#holiday');
  await expect(rows(page)).toHaveCount(1);
  await page.locator('#txSearch').fill('');
  await page.locator('.tagbar .chip[data-tag=holiday]').click();
  await expect(rows(page)).toHaveCount(1);
  await expect(rows(page).locator('.tx-group')).toHaveText('Disney Plus');

  // the Overview counts that payment for #holiday, and only it
  await tab(page, 'overview');
  await expect(page.getByText('Showing only payee groups and payments tagged #holiday')).toBeVisible();
  await page.locator('[data-action=tags-clear]').first().click();
  await page.locator('[data-action=breakdown][data-by=tag]').click();
  await expect(card(page, 'Where it goes').locator('.cat', { hasText: '#holiday' })).toContainText('$13.99');

  // take it off again, then Undo puts it back
  await tab(page, 'txns');
  await page.locator('#txSearch').fill('#holiday');
  await rows(page).first().locator('[data-sel]').check();
  await page.locator('.tx-bulk').getByRole('button', { name: 'Tag…' }).click();
  await page.locator('#payTags [data-tag=holiday]').uncheck();
  await page.locator('#payTags [type=submit]').click();
  await expect(page.locator('#toast')).toContainText('#holiday off 1 payment');
  await expect(rows(page)).toHaveCount(0);
  await page.locator('#toast').getByRole('button', { name: 'Undo' }).click();
  await expect(page.locator('#toast')).toContainText('Tags put back as they were');
  await expect(rows(page)).toHaveCount(1);

  // Manage labels counts it, and deleting the tag takes it off the payment
  await tab(page, 'settings');
  await page.locator('[data-action=manage-labels]').click();
  await page.locator('#manage [data-kind=tag]').click();
  await expect(page.locator('#manage .label-row', { hasText: '#holiday' })).toContainText('1 payment');
  await page.locator('#manage [data-remove="holiday"]').click();
  await expect(page.locator('#toast')).toContainText('#holiday deleted · removed from 1 payment');
});

test('open one payment: add your note, your share and a tag; the table follows, and Undo puts it back', async ({ page }) => {
  await withCardStatement(page);
  await page.locator('#txSearch').fill('disney');
  await rows(page).first().getByRole('button', { name: 'Disney Plus' }).first().click();
  const sheet = page.locator('#payment');
  await expect(sheet.locator('h2')).toHaveText('Disney Plus');
  await expect(sheet.locator('.pay-big')).toHaveText('−$13.99');
  await expect(sheet).toContainText('3 Nov');
  await expect(sheet.locator('#shareNote')).toContainText('Same as the payee group (100%)');
  await sheet.locator('[name=memo]').fill('Shared with Sam');
  await sheet.locator('[name=share]').fill('50');
  await expect(sheet.locator('#shareNote')).toContainText('$7.00 of $13.99 is yours');
  await sheet.locator('#tagInput').fill('kids');
  await page.keyboard.press('Enter');
  await sheet.locator('[type=submit]').click();
  await expect(page.locator('#toast')).toContainText('Payment saved');
  const first = rows(page).first();
  await expect(first.locator('.tx-memo')).toHaveText('Shared with Sam');
  await expect(first.locator('.row-tags')).toHaveText('#kids');
  await expect(first.locator('.tx-amt small')).toHaveText('yours −$7.00');
  await expect(page.locator('.tx-sum')).toContainText('$34.98'); // 7.00 + 13.99 + 13.99, rounded per payment
  // search finds your note
  await page.locator('#txSearch').fill('sam');
  await expect(rows(page)).toHaveCount(1);
  await page.locator('#toast').getByRole('button', { name: 'Undo' }).click();
  await expect(page.locator('#toast')).toContainText('Payment put back as it was');
  await expect(rows(page)).toHaveCount(0);
  await page.locator('#txSearch').fill('disney');
  await expect(rows(page).first().locator('.tx-memo')).toHaveCount(0);

  // a share that isn't a percentage isn't saved
  await rows(page).first().getByRole('button', { name: 'Disney Plus' }).first().click();
  await sheet.locator('[name=share]').fill('120');
  await sheet.locator('[type=submit]').click();
  await expect(sheet.locator('#payError')).toHaveText('Your share is a percentage from 0 to 100.');
});

test('split part of a payment into another payee group, join it back, and Undo', async ({ page }) => {
  await withCardStatement(page);
  await page.locator('#txSearch').fill('disney');
  await rows(page).first().locator('button.tx-name').click();
  const sheet = page.locator('#payment');
  // more than the payment isn't allowed
  await sheet.locator('[name=splitAmount]').fill('20');
  await sheet.locator('[data-split]').click();
  await expect(sheet.locator('#payError')).toContainText('less than $13.99');
  await sheet.locator('[name=splitAmount]').fill('4.99');
  await sheet.locator('[data-split]').click();
  await picker(page).locator('.pick-search').fill('Gift cards');
  await picker(page).getByRole('button', { name: /Create “Gift cards”/ }).click();
  await expect(page.locator('#toast')).toContainText('Split $4.99 off into Gift cards');

  // two rows now, both marked split, adding up to what the bank took
  await expect(rows(page)).toHaveCount(4);
  await expect(page.locator('.tx-sum')).toContainText('Out $41.97');
  const parts = page.locator('.tx-table tbody tr', { has: page.locator('.split-chip') });
  await expect(parts).toHaveCount(2);
  await expect(parts.locator('.tx-group')).toHaveText(['Disney Plus', 'Gift cards']);
  await expect(parts.locator('.tx-amt')).toHaveText(['−$9.00', '−$4.99']);

  // the part shows the whole split, and joins back
  await parts.nth(1).locator('button.tx-name').click(); // the part in Gift cards
  await expect(sheet.locator('.pay-fact', { hasText: 'The bank’s payment' })).toContainText('$13.99');
  await sheet.getByRole('button', { name: 'Join back into Disney Plus' }).click();
  await expect(page.locator('#toast')).toContainText('Joined back into Disney Plus · “Gift cards” removed (empty)');
  await expect(rows(page)).toHaveCount(3);
  await expect(page.locator('.split-chip')).toHaveCount(0);
  await expect(rows(page).first().locator('.tx-amt')).toHaveText('−$13.99');
  // Undo splits it again
  await page.locator('#toast').getByRole('button', { name: 'Undo' }).click();
  await expect(page.locator('#toast')).toContainText('Split again, as it was');
  await expect(rows(page)).toHaveCount(4);
  await expect(page.locator('.split-chip')).toHaveCount(2);
});

/** Split `amount` off the first payment row into a payee group picked (or created) by `group`. */
async function splitOff(page, amount, group, { create = false } = {}) {
  await rows(page).first().locator('button.tx-name').click();
  await page.locator('#payment [name=splitAmount]').fill(amount);
  await page.locator('#payment [data-split]').click();
  await picker(page).locator('.pick-search').fill(group);
  if (create) await picker(page).getByRole('button', { name: new RegExp(`Create “${group}”`) }).click();
  else await picker(page).locator('[data-pick]', { hasText: group }).first().click();
  await expect(page.locator('#toast')).toContainText(`off into ${group}`);
}

test('a split payment is still skipped on re-import, and undoing the import takes all its parts', async ({ page }) => {
  await withCardStatement(page);
  await page.locator('#txSearch').fill('disney');
  await splitOff(page, '4.99', 'Gift cards', { create: true });
  await expect(rows(page)).toHaveCount(4);

  // The same statement again: the split payment isn't offered again
  await tab(page, 'settings');
  await page.locator('#bankFile').setInputFiles(csv('commbank-credit-card.csv'));
  await expect(page.locator('#import')).toContainText('already imported or ignored — skipped');
  await expect(page.locator('#import .imp-row', { hasText: 'DISNEY' })).toHaveCount(0);
  await page.locator('#import .sheet-head [data-close]').click();

  // Undo the import: the payment and the part split off it both go
  await page.locator('[data-action=undo-last-import]').click();
  await expect(page.locator('#toast')).toContainText('Import undone · “Gift cards” removed (empty)');
  await tab(page, 'txns');
  await page.locator('#txSearch').fill('disney');
  await expect(rows(page)).toHaveCount(0);
  await page.locator('#txSearch').fill('gift cards');
  await expect(rows(page)).toHaveCount(0);
  // …and the payee group the split made, now empty, goes too
  await tab(page, 'entries');
  await expect(page.locator('.list .row', { hasText: 'Gift cards' })).toHaveCount(0);
});

test('split into a payee group of the other type: the sign flips, the bank total stays, and it joins back', async ({ page }) => {
  await withCardStatement(page);
  await page.locator('#txSearch').fill('disney');
  await splitOff(page, '4.99', 'Salary');
  const parts = page.locator('.tx-table tbody tr', { has: page.locator('.split-chip') });
  await expect(parts.locator('.tx-group')).toHaveText(['Disney Plus', 'Salary']);
  // still money out as the bank saw it, in the income group too
  await expect(parts.locator('.tx-amt')).toHaveText(['−$9.00', '−$4.99']);
  await expect(page.locator('.tx-sum')).toContainText('Out $41.97');
  await parts.nth(1).locator('button.tx-name').click();
  await expect(page.locator('#payment .pay-big')).toHaveText('−$4.99');
  await expect(page.locator('#payment .pay-fact', { hasText: 'The bank’s payment' })).toContainText('$13.99');
  await page.locator('#payment').getByRole('button', { name: 'Join back into Disney Plus' }).click();
  await expect(page.locator('#toast')).toContainText('Joined back into Disney Plus');
  await expect(page.locator('#toast')).not.toContainText('removed');            // Salary is yours: it stays
  await expect(rows(page).first().locator('.tx-amt')).toHaveText('−$13.99');
});

test('a split payment is never matched as the other side of a transfer', async ({ page }) => {
  await openWithSample(page);
  // The savings statement's transfer to the card lands in a payee group of its own…
  await tab(page, 'settings');
  await page.locator('#bankFile').setInputFiles(csv('savings-card-payoff.csv'));
  await expect(page.locator('#import')).toBeVisible();
  await nameAccounts(page);
  await page.locator('#import .sheet-head [data-apply]').click();
  await expect(page.locator('#toast')).toContainText('Logged 2 payments');
  // …and is split, so its amount is no longer what the bank moved
  await tab(page, 'txns');
  await page.locator('#txSearch').fill('transfer to xx1234');
  await expect(rows(page)).toHaveCount(1);
  await splitOff(page, '50', 'Groceries');

  // The card statement's other side isn't matched to it, so nothing is taken out of spending
  await tab(page, 'settings');
  await page.locator('#bankFile').setInputFiles(csv('commbank-credit-card.csv'));
  await expect(page.locator('#import')).toBeVisible();
  await nameAccounts(page);
  const pay = page.locator('#import .imp-row', { has: page.locator('.imp-desc', { hasText: 'PAYMENT RECEIVED' }) });
  await expect(pay).not.toContainText('↔ CommBank account');
  await expect(page.locator('#import')).not.toContainText('taken out of it');
  await page.locator('#import .sheet-head [data-apply]').click();
  await expect(page.locator('#toast')).not.toContainText('taken out of spending');
  await tab(page, 'txns');
  await page.locator('#txSearch').fill('transfer to xx1234');
  await expect(rows(page)).toHaveCount(2);                                       // both parts still there
});

test('Where it goes opens the payments behind a figure, with how the Overview counts it', async ({ page }) => {
  await withCardStatement(page);
  await tab(page, 'overview');
  const cat = card(page, 'Where it goes').locator('button.cat', { hasText: 'Subscriptions' });
  const figure = (await cat.locator('.cat-top > span').nth(1).textContent()).split(' ')[0];
  await cat.click();

  await expect(page.locator('#title')).toHaveText('Transactions');
  await expect(page.locator('.tx-origin')).toContainText(`Subscriptions · November 2026 · ${figure}`);
  await expect(page.getByRole('button', { name: /^Filters & sort/ })).toHaveText('Filters & sort · 2 on');
  await page.getByRole('button', { name: /^Filters & sort/ }).click();
  await expect(page.locator('[data-tx=category]')).toHaveValue('Subscriptions');
  await expect(page.locator('[data-tx=period] option:checked')).toHaveText('This month');
  await expect(rows(page).locator('.tx-cat')).toHaveText(Array(await rows(page).count()).fill('Subscriptions'));
  // the panel is open, and its Overview column adds up to the figure clicked
  const panel = page.locator('.tx-groups');
  await expect(panel).toHaveAttribute('open', '');
  await expect(panel.locator('.tx-g-total > span').nth(2)).toHaveText(`−${figure}`);
  await expectNoHorizontalScroll(page);
  await shot(page, 'transactions-drill');

  // back to where you were
  await page.getByRole('button', { name: '‹ Overview' }).click();
  await expect(page.locator('#title')).toHaveText('Overview');
});

test('Income, Expenses, budgets and a chart month open their payments', async ({ page }) => {
  await withCardStatement(page);
  await tab(page, 'overview');
  await page.locator('.summary button.drill-fig', { hasText: 'Expenses' }).click();
  await expect(page.locator('.tx-toolbar .seg button.on')).toHaveText('Money out');
  await expect(page.locator('.tx-amt.pos')).toHaveCount(0);

  await tab(page, 'overview');
  await card(page, 'Budgets').locator('button.cat', { hasText: 'Groceries' }).click();
  await expect(page.locator('.tx-origin')).toContainText('Groceries · budget for November 2026');
  await page.getByRole('button', { name: /^Filters & sort/ }).click();
  await expect(page.locator('[data-tx=category]')).toHaveValue('Groceries');

  await tab(page, 'overview');
  // pick October on the chart (a month that's gone), feeling along from the right
  await page.locator('.chart-svg').scrollIntoViewIfNeeded();
  const svg = await page.locator('.chart-svg').boundingBox();
  for (let x = svg.width - 2; x > 0; x -= 6) {
    await page.mouse.click(svg.x + x, svg.y + svg.height / 2);
    if ((await page.locator('#readout .ro-month').textContent()) === 'October 2026') break;
  }
  await expect(page.locator('#readout .ro-month')).toHaveText('October 2026');
  await page.locator('#readout').getByRole('button', { name: 'See the payments ›' }).click();
  await page.getByRole('button', { name: /^Filters & sort/ }).click();
  await expect(page.locator('[data-tx=period] option:checked')).toHaveText('October 2026');
  await expect(page.locator('.tx-date', { hasText: 'Nov' })).toHaveCount(0);
  await expect(page.locator('.tx-date', { hasText: 'Oct' }).first()).toBeVisible();
});
