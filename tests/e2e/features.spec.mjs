// Labels, payments, varying bills, shares, budgets, payday, year view.
import { test, expect, openWithSample, tab, card, row, editEntry, sheetPage, save } from './helpers.mjs';

test.describe('labels', () => {
  test('spelling snaps to existing labels and tags are tidied', async ({ page }) => {
    await openWithSample(page);
    await page.locator('#addBtn').click();
    await page.fill('[name=name]', 'Apple TV');
    await page.fill('[name=amount]', '8.99');
    await page.fill('[name=category]', '  subscriptions ');
    await page.fill('[name=method]', 'credit CARD');
    await page.fill('#tagInput', 'Video Streaming');
    await page.keyboard.press('Enter');
    await save(page);
    await tab(page, 'entries');
    await expect(row(page, 'Apple TV')).toContainText('Subscriptions · Credit card');
    await expect(row(page, 'Apple TV')).toContainText('#video-streaming');
  });

  test('manage labels: merge a method, rename and delete a tag', async ({ page }) => {
    await openWithSample(page);
    await tab(page, 'settings');
    await page.locator('[data-action=manage-labels]').click();
    await page.locator('#manage [data-kind=method]').click();
    page.answers.push('credit card');
    await page.locator('#manage [data-rename="Apple Pay"]').click();
    await expect(page.locator('#manage .label-row')).not.toContainText(['Apple Pay']);
    await page.locator('#manage [data-kind=tag]').click();
    page.answers.push('Tunes');
    await page.locator('#manage [data-rename="music"]').click();
    await expect.poll(() => page.locator('#manage .label-row .row-title').allInnerTexts()).toContain('#tunes');
    await page.locator('#manage [data-remove="taxable"]').click();
    // the list redraws after the change is saved — wait for it rather than reading it straight away
    await expect.poll(() => page.locator('#manage .label-row .row-title').allInnerTexts()).not.toContain('#taxable');
    expect(await page.locator('#manage .label-row .row-title').allInnerTexts()).not.toContain('#music');
  });
});

test.describe('payments', () => {
  test('To pay: overdue manual payment, Mark paid clears it', async ({ page }) => {
    await openWithSample(page);
    const toPay = card(page, 'To pay');
    await expect(toPay.locator('.pay-item', { hasText: 'Window cleaner' })).toContainText('Overdue · was due 12 Nov');
    await expect(toPay.locator('.pay-item', { hasText: 'Piano lessons' })).toContainText('Due 26 Nov');
    page.answers.push('22');
    await toPay.locator('.pay-item', { hasText: 'Window cleaner' }).locator('[data-action=mark-paid]').click();
    await expect(toPay.locator('.pay-item', { hasText: 'Window cleaner' })).toHaveCount(0);
    await tab(page, 'entries');
    await expect(row(page, 'Window cleaner')).toContainText('Last £22.00 on 21 Nov');
  });

  test('skip a payment: from To pay or the payee group, with Undo; Save keeps it', async ({ page }) => {
    await openWithSample(page);
    const piano = card(page, 'To pay').locator('.pay-item', { hasText: 'Piano lessons' });
    await piano.locator('[data-action=skip-due]').click();
    await expect(page.locator('#toast')).toContainText('Skipped Piano lessons on 26 Nov');
    await expect(piano).toHaveCount(0);
    await page.locator('#toast').getByRole('button', { name: 'Undo' }).click();
    await expect(page.locator('#toast')).toContainText('Piano lessons is due on 26 Nov again');
    await expect(piano).toHaveCount(1);

    // From the payee group: the next due date moves on, and the skip is listed
    await editEntry(page, 'Piano lessons');
    const sum = page.locator('#sheet .sum-card');
    const nextDue = sum.locator('.stat', { hasText: 'Next due' });
    await expect(nextDue).toContainText('26 Nov');
    await sum.getByRole('button', { name: 'Skip the 26 Nov payment' }).click();
    await expect(page.locator('#sheet .sum-card [data-unskip]')).toHaveText(/26 Nov/);
    await expect(page.locator('#sheet .sum-card .stat', { hasText: 'Next due' })).not.toContainText('26 Nov');
    // Saving the sheet (opened before the skip) keeps it
    await save(page);
    await tab(page, 'overview');
    await expect(piano).toHaveCount(0);

    // …and taking it back from the payee group brings it back to To pay
    await editEntry(page, 'Piano lessons');
    await page.locator('#sheet [data-unskip]').click();
    await expect(page.locator('#toast')).toContainText('Piano lessons is due on 26 Nov again');
    await expect(page.locator('#sheet .sum-card [data-unskip]')).toHaveCount(0);
    await page.locator('#sheet [data-close]').first().click();
    await tab(page, 'overview');
    await expect(piano).toHaveCount(1);
  });

  test('Set aside: bills not paid monthly, what to put aside a month and by now; a row opens the group', async ({ page }) => {
    await openWithSample(page);
    const aside = page.locator('#setAside');
    await expect(aside.locator('h3')).toHaveText('Set aside');
    await expect(aside.locator('.aside-sum')).toContainText('Put aside a month£32.15');    // Water: about £96.45 a quarter
    const water = aside.locator('.row', { hasText: 'Water' });
    await expect(water).toContainText('Quarterly · 10 Feb 2027');
    await expect(water).toContainText('−£96.45');
    await expect(aside.locator('.row', { hasText: 'Netflix' })).toHaveCount(0);           // monthly
    await water.click();
    await expect(page.locator('#sheet [name=name]')).toHaveValue('Water');
  });

  test('varying bill: estimate follows the latest three payments; credits are left out', async ({ page }) => {
    await openWithSample(page);
    await editEntry(page, 'Water');
    await expect(page.locator('#prices input[name=pamount]').first()).toBeHidden(); // amounts come from the log
    await sheetPage(page, 'transactions');
    await page.locator('[data-add-payment]').click();
    await page.locator('#payments .pay-row').first().locator('[name=payamount]').fill('101.10');
    await page.locator('[data-add-payment]').click();
    await page.locator('#payments .pay-row').first().locator('[name=payamount]').fill('15');
    await page.locator('#payments .pay-row').first().locator('[data-flip-sign]').click();       // ± makes it a credit
    await expect(page.locator('#payments .pay-row').first().locator('[name=payamount]')).toHaveValue('-15');
    await expect(page.locator('#payments .pay-row').first()).toHaveClass(/credit/);
    await expect(page.locator('#payments .pay-row').first().locator('.pay-kind')).toHaveText('Credit');
    await save(page);
    await tab(page, 'entries');
    await expect(row(page, 'Water')).toContainText('−≈£98.08'); // (104.75 + 88.40 + 101.10) / 3
  });

  test('varying bill with no amount shows "Varies" until a payment is logged', async ({ page }) => {
    await openWithSample(page);
    await page.locator('#addBtn').click();
    await page.fill('[name=name]', 'Gas');
    await page.check('[name=variable]', { force: true });
    await expect(page.locator('.lbl-amount')).toHaveText('Estimate');
    await save(page);
    await tab(page, 'entries');
    await expect(row(page, 'Gas')).toContainText('Varies');
    await editEntry(page, 'Gas');
    await sheetPage(page, 'transactions');
    await page.locator('[data-add-payment]').click();
    await page.locator('#payments .pay-row').first().locator('[name=payamount]').fill('180');
    await save(page);
    await expect(row(page, 'Gas')).toContainText('−≈£180.00');
  });

  test('your share: shown in lists, validated in the form', async ({ page }) => {
    await openWithSample(page);
    await tab(page, 'entries');
    await expect(row(page, 'Rent')).toContainText('your 50% of £1,010.00');
    await editEntry(page, 'Rent');
    await page.fill('[name=share]', '150');
    await save(page);
    await expect(page.locator('#formError')).toHaveText('Your share must be between 1 and 100%.');
  });

  test('notice period moves the contract warning earlier', async ({ page }) => {
    await openWithSample(page);
    await expect(card(page, 'Contracts').locator('.row', { hasText: 'Phone contract' }))
      .toContainText('Give notice by 6 Dec (in 15 days)');
  });
});

test.describe('reports', () => {
  test('budgets card, adding a budget, and the duplicate check', async ({ page }) => {
    await openWithSample(page);
    await expect(card(page, 'Budgets').locator('.cat', { hasText: 'Subscriptions' })).toContainText('Over by £3.93');
    await tab(page, 'settings');
    await page.locator('[data-action=manage-budgets]').click();
    await page.check('#budgetForm [name=kind][value=tag]', { force: true });
    await page.fill('#budgetForm [name=label]', 'Streaming');
    await page.fill('#budgetForm [name=amount]', '25');
    await page.locator('[data-save-budget]').click();
    await expect(page.locator('#budgets .label-row')).toContainText(['#streaming']);
    await page.check('#budgetForm [name=kind][value=category]', { force: true });
    await page.fill('#budgetForm [name=label]', 'groceries');
    await page.fill('#budgetForm [name=amount]', '99');
    await page.locator('[data-save-budget]').click();
    await expect(page.locator('#budgetError')).toHaveText('There\'s already a budget for “Groceries”.');
  });

  test('saving an entry that pushes a budget further over shows a warning', async ({ page }) => {
    await openWithSample(page);
    await editEntry(page, 'Netflix');
    await page.locator('#prices .price-row').last().locator('[name=pamount]').fill('22.99');
    await save(page);
    await expect(page.locator('#toast')).toHaveText(/Over your Subscriptions budget by £13\.93 this month/, { timeout: 5000 });
  });

  test('until payday: balance gives a running total and what is left', async ({ page }) => {
    await openWithSample(page);
    const pd = card(page, 'Until payday');
    await expect(pd.locator('.card-head')).toContainText('Salary · 28 Nov · in 7 days');
    await page.fill('#balance', '1,250');
    await page.locator('#balance').dispatchEvent('change');
    await expect(pd.locator('.pd-summary')).toContainText('Going out£162.00');
    await expect(pd.locator('.pd-summary')).toContainText('Left before payday£1,088.00');
    await expect(pd.locator('.pd-row').first()).toContainText('£1,230.00');
  });

  test('month / year switch', async ({ page }) => {
    await openWithSample(page);
    await page.locator('[data-action=period][data-period=year]').click();
    await expect(page.locator('.summary-head')).toHaveText('Per year at today’s rates');
    await expect(card(page, 'Biggest changes').locator('.row').first()).toContainText('/yr');
    await tab(page, 'entries');
    await expect(page.locator('.group-title').first()).toContainText('/yr net');
    await tab(page, 'overview');
    // The last 12 full months, as they were (one-offs and ended bills included)
    await page.locator('[data-action=period][data-period=last12]').click();
    await expect(page.locator('.summary-head')).toHaveText(/Nov 2025 – Oct 2026/);
    await expect(page.locator('.summary .fine')).toContainText('last 12 full months');
    await tab(page, 'entries');
    await expect(page.locator('.row-amt small', { hasText: 'last 12 mo' }).first()).toBeVisible();
    await tab(page, 'overview');
    await page.locator('[data-action=period][data-period=month]').click();
    await expect(page.locator('.summary-head')).toHaveText('November 2026');
  });
});

test.describe('undo', () => {
  test('deleting a tag, a budget or a payment can be undone', async ({ page }) => {
    await openWithSample(page);
    await tab(page, 'settings');
    // a tag: gone from its groups, then back on them
    await page.locator('[data-action=manage-labels]').click();
    await page.locator('#manage [data-kind=tag]').click();
    await page.locator('#manage [data-remove="shared"]').click();
    await expect(page.locator('#toast')).toContainText('#shared deleted · removed from');
    await expect.poll(() => page.locator('#manage .label-row .row-title').allInnerTexts()).not.toContain('#shared');
    await page.locator('#toast').getByRole('button', { name: 'Undo' }).click();
    await expect(page.locator('#toast')).toContainText('#shared is back');
    await expect.poll(() => page.locator('#manage .label-row .row-title').allInnerTexts()).toContain('#shared');
    await page.locator('#manage [data-close]').click();
    await tab(page, 'entries');
    await expect(row(page, 'Netflix')).toContainText('#shared');

    // a budget, put back where it was in the list
    await tab(page, 'settings');
    await page.locator('[data-action=manage-budgets]').click();
    const names = () => page.locator('#budgets .label-row .row-title').allInnerTexts();
    const before = await names();
    await page.locator('#budgets [data-delete-budget]').first().click();
    await expect(page.locator('#toast')).toContainText('deleted');
    await expect.poll(async () => (await names()).length).toBe(before.length - 1);
    await page.keyboard.press('Control+z');
    await expect(page.locator('#toast')).toContainText('is back');
    await expect.poll(names).toEqual(before);
    await page.locator('#budgets [data-close]').click();

    // a payment in a payee group's sheet: back in its place before saving
    await editEntry(page, 'Piano lessons');
    await sheetPage(page, 'transactions');
    const rows = page.locator('#payments .pay-row');
    const count = await rows.count();
    const first = await rows.first().locator('[name=paydate]').inputValue();
    await rows.first().locator('[data-remove-payment]').click();
    await expect(rows).toHaveCount(count - 1);
    await expect(page.locator('#toast')).toContainText('Payment removed');
    await page.locator('#toast').getByRole('button', { name: 'Undo' }).click();
    await expect(rows).toHaveCount(count);
    await expect(rows.first().locator('[name=paydate]')).toHaveValue(first);
  });
});

test('savings goals: add one, see it on the Overview, update it, delete with Undo', async ({ page }) => {
  await openWithSample(page);
  await tab(page, 'settings');
  await page.locator('[data-action=manage-goals]').click();
  await page.locator('#goalForm [name=name]').fill('Holiday');
  await page.locator('#goalForm [name=target]').fill('3000');
  await page.locator('#goalForm [name=date]').fill('2027-05-21');
  await page.locator('#goalForm [name=saved]').fill('1200');
  await page.locator('[data-save-goal]').click();
  await expect(page.locator('#goals .label-row')).toContainText('£1,200.00 of £3,000.00 · by 21 May 2027');

  // or what's gone to a payee group: the sample's £200 a month to Savings
  await page.locator('#goalForm [name=name]').fill('House deposit');
  await page.locator('#goalForm [name=target]').fill('20000');
  await page.locator('#goalForm [value=group]').check({ force: true });
  await expect(page.locator('#goalForm [name=account]')).toBeHidden();
  await page.locator('#goalForm [name=groupId]').selectOption({ label: 'Savings' });
  await page.locator('#goalForm [name=from]').fill('2026-06-01');
  await page.locator('[data-save-goal]').click();
  await page.locator('#goals [data-close]').click();

  await tab(page, 'overview');
  const goals = card(page, 'Savings goals');
  await expect(goals.locator('.cat').first()).toContainText('£1,800.00 to go · £300.00 a month to reach it by 21 May 2027');
  await expect(goals.locator('.cat').nth(1)).toContainText('£1,200.00 of £20,000.00'); // Jun–Nov: 6 × £200

  await goals.locator('.cat').first().click();
  await expect(page.locator('#goals h2')).toHaveText('Savings goals');
  await page.locator('#goalForm [name=saved]').fill('3000');
  await page.locator('[data-save-goal]').click();
  await page.locator('#goals [data-close]').click();
  await expect(goals.locator('.cat').first()).toContainText('Reached');

  await goals.getByRole('button', { name: 'Edit' }).click();
  await page.locator('#goals [data-delete-goal]').first().click();
  await expect(page.locator('#goals .label-row')).toHaveCount(1);
  await page.locator('#toast .toast-undo').click();
  await expect(page.locator('#goals .label-row')).toHaveCount(2);
});
