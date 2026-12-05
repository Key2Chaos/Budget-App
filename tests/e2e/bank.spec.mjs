// Importing a CommBank-style statement (made-up data), as an Australian user would.
import { fileURLToPath } from 'node:url';
import { test, expect, openWithSample, tab, row, editEntry, sheetPage, fixturePath, nameAccounts } from './helpers.mjs';

test.use({ locale: 'en-AU', timezoneId: 'Australia/Sydney' });
const csv = name => fileURLToPath(new URL(`../fixtures/bank/${name}`, import.meta.url));
const imp = page => page.locator('#import');
// a transaction row, found by its description (not the entry names in its dropdown)
const txn = (page, text) => imp(page).locator('.imp-row', { has: page.locator('.imp-desc', { hasText: text }) });

/** Open a statement for import, giving it the account it's offered unless `keep` (to check that first). */
async function chooseFile(page, name, { keep = false } = {}) {
  await tab(page, 'settings');
  await page.locator('#bankFile').setInputFiles(csv(name));
  await expect(imp(page)).toBeVisible();
  if (!keep) await nameAccounts(page);
}

test('credit card statement: matches, recurring, ignore payee, import, no duplicates on re-import', async ({ page }) => {
  await openWithSample(page);
  await chooseFile(page, 'commbank-credit-card.csv');

  // File details and detected settings
  await expect(imp(page)).toContainText('14 transactions');
  await expect(page.locator('#impAccount')).toHaveValue('CommBank credit card');
  await expect(imp(page).locator('[data-order=DMY]')).toHaveClass(/on/);
  await expect(imp(page)).toContainText('Date order detected from the file.');

  // Matched to existing entries
  for (const [text, entry] of [['NETFLIX.COM', 'Netflix'], ['SPOTIFY', 'Spotify'], ['APPLE.COM', 'Apple One'], ['AAMI INSURANCE', 'Car insurance']]) {
    const sel = txn(page, text).first().locator('select');
    await expect(sel.locator('option:checked'), text).toHaveText(entry);
  }
  // Recurring, not yet an entry: added by default
  const recurring = imp(page).locator('.label-row', { hasText: 'Disney Plus' });
  await expect(recurring).toContainText('3 × $13.99 · monthly');
  await expect(recurring.locator('[data-new]')).toHaveText('✓ Adding');
  await expect(txn(page, 'DISNEY PLUS').first().locator('select option:checked')).toHaveText('+ New payee group: Disney Plus (monthly)');
  // Switching one off gives it an entry of its own with no set schedule instead
  const google = imp(page).locator('.label-row', { hasText: 'Google' });
  await google.locator('[data-new]').click();
  await expect(google.locator('[data-new]')).toHaveText('Add as payee group');
  await expect(txn(page, 'GOOGLE').first().locator('select option:checked')).toHaveText('+ New payee group: Google One (no set schedule)');

  // Every other payee gets an entry of its own unless you choose (not a catch-all)
  await expect(txn(page, 'KMART').locator('select option:checked')).toHaveText('+ New payee group: Kmart Bondi');
  // Paying off the card is a transfer between your accounts, not income
  await expect(imp(page)).toContainText('Transfers between your accounts (1)');
  await expect(txn(page, 'PAYMENT RECEIVED').locator('select option:checked')).toHaveText('Transfer between my accounts');
  await expect(txn(page, 'PAYMENT RECEIVED')).toContainText('looks like a transfer');
  await txn(page, 'WOOLWORTHS').locator('select').selectOption('ignore-payee');
  await txn(page, 'KMART').locator('select').selectOption('');                     // decide later
  await page.screenshot({ path: test.info().outputPath('import-review.png'), fullPage: true });

  await imp(page).locator('.sheet-head [data-apply]').click();
  await expect(page.locator('#toast')).toContainText('added 2 payee groups');           // Disney Plus + Google One
  await expect(page.locator('#toast')).toContainText('1 transfer');
  await expect(page.locator('#toast')).toContainText('ignored 1');

  await tab(page, 'entries');
  await expect(row(page, 'Disney Plus')).toContainText('Monthly');
  await expect(row(page, 'Disney Plus')).toContainText('Last $13.99 on 3 Nov');
  await expect(row(page, 'Car insurance')).toContainText('Last $56.00 on 18 Nov');
  await expect(row(page, 'Google One')).toHaveCount(1);
  await expect(row(page, 'Everyday spending – CommBank credit card')).toHaveCount(0);
  await expect(row(page, 'Other income – CommBank credit card')).toHaveCount(0);

  // Same file again: everything already handled is skipped
  await chooseFile(page, 'commbank-credit-card.csv');
  await expect(imp(page)).toContainText('already imported or ignored — skipped');
  await expect(txn(page, 'NETFLIX.COM')).toHaveCount(0);
  await expect(txn(page, 'WOOLWORTHS')).toHaveCount(0);
  await expect(txn(page, 'KMART')).toHaveCount(1);            // was skipped, so it comes back to decide
});

test('savings statement: income and transfers matched; payments land on the right due dates', async ({ page }) => {
  await openWithSample(page);
  await chooseFile(page, 'commbank-savings.csv');
  await expect(page.locator('#impAccount')).toHaveValue('CommBank account');   // no accounts yet: a name box
  await expect(txn(page, 'Salary').locator('select option:checked')).toHaveText('Salary');
  await expect(txn(page, 'Rent November').locator('select option:checked')).toHaveText('Rent');
  await expect(txn(page, 'ORIGIN ENERGY').locator('select option:checked')).toHaveText('Electricity & gas');
  await imp(page).locator('.sheet-head [data-apply]').click();
  await expect(page.locator('#toast')).toContainText('Logged');
  await editEntry(page, 'Rent');
  const pay = page.locator('#payments .pay-row').first();
  await expect(pay.locator('[name=paydate]')).toHaveValue('2026-11-01');
  await expect(pay.locator('[name=payamount]')).toHaveValue('1010.00');
});

test('a payment already logged by hand is updated with the bank date, not added again', async ({ page }) => {
  await openWithSample(page);
  // The sample water bill has a hand-logged $88.40 on 10 Aug; move it to 12 Aug, as if marked paid late.
  await editEntry(page, 'Water');
  await sheetPage(page, 'transactions');
  const pays = page.locator('#payments .pay-row');
  const before = await pays.count();
  const aug = pays.filter({ has: page.locator('[name=payamount][value="88.40"]') });
  await aug.locator('[name=paydate]').fill('2026-08-12');
  await page.locator('.sheet-head [type=submit]').click();
  await expect(page.locator('#sheet[open]')).toHaveCount(0);

  await chooseFile(page, 'commbank-savings.csv');
  const water = txn(page, 'SYDNEY WATER');
  await water.locator('select').selectOption({ label: 'Water' });
  await expect(water).toContainText('already logged 12 Aug');
  await imp(page).locator('.sheet-head [data-apply]').click();
  await expect(page.locator('#toast')).toContainText("updated 1 you'd logged");

  await editEntry(page, 'Water');
  await sheetPage(page, 'transactions');
  await expect(pays).toHaveCount(before);                                   // no second copy
  await expect(pays.filter({ has: page.locator('[name=paydate][value="2026-08-10"]') })).toHaveCount(1); // bank's date
});

test('accounts: pick from previous ones, rename without losing duplicate detection', async ({ page }) => {
  await openWithSample(page);
  await chooseFile(page, 'commbank-credit-card.csv');
  await expect(page.locator('#impAccountPick')).toHaveCount(0);            // first import: just a name box
  await imp(page).locator('.sheet-head [data-apply]').click();
  await expect(page.locator('#toast')).toContainText('Logged');

  // Rename it in Settings → Accounts
  await tab(page, 'settings');
  await page.locator('[data-action=open-accounts]').click();
  await expect(page.locator('#accounts')).toContainText('Credit card');      // the type is guessed from the name
  page.answers.push('Everyday card');
  await page.getByRole('button', { name: 'Rename CommBank credit card' }).click();
  // (entries an import adds use a payment method like "Credit card", not the account's name, so none change)
  await expect(page.locator('#toast')).toContainText('Account renamed');
  await expect(page.locator('#accounts')).toContainText('imported as “CommBank credit card”');
  await page.locator('#accounts [data-close]').click();
  await expect(page.locator('#view')).toContainText('Everyday card');

  // Next import picks the renamed account, and still knows what was imported
  await chooseFile(page, 'commbank-credit-card.csv');
  await expect(page.locator('#impAccountPick option:checked')).toHaveText('Everyday card');
  await expect(imp(page)).toContainText('already imported or ignored — skipped');
  await expect(txn(page, 'NETFLIX.COM')).toHaveCount(0);

  // "New account…" offers a name box; typing an existing name goes back to that account
  await page.locator('#impAccountPick').selectOption({ label: 'New account…' });
  await expect(page.locator('#impAccount')).toBeVisible();
  await expect(txn(page, 'NETFLIX.COM')).not.toHaveCount(0);               // a different account: nothing known yet
  await page.locator('#impAccount').fill('everyday card');
  await page.locator('#impAccount').blur();
  await expect(page.locator('#impAccountPick option:checked')).toHaveText('Everyday card');
  await expect(txn(page, 'NETFLIX.COM')).toHaveCount(0);
});

test('the account is yours to name the first time, and to choose after that unless it’s recognised', async ({ page }) => {
  await openWithSample(page);
  await chooseFile(page, 'commbank-savings.csv', { keep: true });
  // First import: an empty name box, with the bank's name only as a hint
  await expect(page.locator('#impAccountPick')).toHaveCount(0);
  await expect(page.locator('#impAccount')).toHaveValue('');
  await expect(page.locator('#impAccount')).toHaveAttribute('placeholder', 'e.g. CommBank account');
  await imp(page).locator('.sheet-head [data-apply]').click();
  await expect(page.locator('#impNeedAccount')).toContainText('Name this account');
  await expect(page.locator('#impAccount')).toBeFocused();
  await expect(imp(page)).toBeVisible();                                       // nothing imported yet
  await page.locator('#impAccount').fill('Joint savings');
  await page.locator('#impAccount').blur();
  await expect(page.locator('#impNeedAccount')).toHaveCount(0);
  await imp(page).locator('.sheet-head [data-apply]').click();
  await expect(page.locator('#toast')).toContainText('Logged');

  // A statement from somewhere new: choose an account, or a new one
  await chooseFile(page, 'commbank-credit-card.csv', { keep: true });
  await expect(page.locator('#impAccountPick option:checked')).toHaveText('Choose an account…');
  await expect(page.locator('#impAccount')).toHaveCount(0);
  await imp(page).locator('.sheet-head [data-apply]').click();
  await expect(page.locator('#impNeedAccount')).toContainText('Choose which account');
  await page.locator('#impAccountPick').selectOption({ label: 'New account…' });
  await expect(page.locator('#impAccount')).toHaveValue('');
  await expect(page.locator('#impAccount')).toBeFocused();
  await page.locator('#impAccount').fill('Visa');
  await page.locator('#impAccount').blur();
  await imp(page).locator('.sheet-head [data-apply]').click();
  await expect(page.locator('#toast')).toContainText('Logged');

  // The same statement again is recognised: its account is already chosen
  await chooseFile(page, 'commbank-credit-card.csv', { keep: true });
  await expect(page.locator('#impAccountPick option:checked')).toHaveText('Visa');
  await expect(imp(page)).toContainText('already imported or ignored — skipped');
});

test('name a payee: shown on this and future imports, choices kept, used in payment notes', async ({ page }) => {
  await openWithSample(page);
  await chooseFile(page, 'commbank-credit-card.csv');
  await txn(page, 'WOOLWORTHS').locator('select').selectOption('ignore-payee');   // a choice made before renaming

  page.answers.push('School uniforms');
  await txn(page, 'KMART').getByRole('button', { name: /^Rename|^Name|KMART/ }).click();
  await expect(txn(page, 'KMART').locator('.imp-name')).toHaveText('School uniforms');
  await expect(txn(page, 'KMART')).toContainText('KMART');                          // the bank's text stays visible
  await expect(txn(page, 'WOOLWORTHS').locator('select option:checked')).toHaveText('Always ignore this payee');
  await txn(page, 'KMART').screenshot({ path: test.info().outputPath('named-payee.png') });

  await txn(page, 'KMART').locator('select').selectOption({ label: 'Groceries' });
  await imp(page).locator('.sheet-head [data-apply]').click();
  await expect(page.locator('#toast')).toContainText('Logged');
  await editEntry(page, 'Groceries');
  await expect(page.locator('#payments')).toContainText('School uniforms');

  // Settings remembers it, and the next import shows the name straight away
  await page.locator('#sheet .sheet-head [data-close]').click();
  await tab(page, 'settings');
  // …and so does Settings → Payees
  await page.locator('[data-action=open-payees]').click();
  await expect(page.locator('#payees')).toContainText('School uniforms');
});

test('only deliberate choices are remembered; remembered matches and imported payments can be cleared', async ({ page }) => {
  await openWithSample(page);
  await chooseFile(page, 'commbank-savings.csv');
  const salaryCount = await txn(page, 'Salary').count();
  await imp(page).locator('.sheet-head [data-apply]').click();
  await expect(page.locator('#toast')).toContainText('Logged');

  // Remove only the imported payments (keep remembered matches)
  await tab(page, 'settings');
  await page.locator('[data-action=undo-imports]').click();
  const undo = page.locator('#undoImports');
  await expect(undo).toContainText(/Remove \d+ imported payments/);
  await undo.locator('[name=rules]').uncheck();
  await undo.locator('[data-undo]').click();
  await expect(page.locator('#toast')).toContainText('Bank imports undone');

  // Re-import: name matches were remembered; ORIGIN (matched on exact amount only) was not
  await chooseFile(page, 'commbank-savings.csv');
  await expect(imp(page)).not.toContainText('already imported or ignored');
  await expect(txn(page, 'Rent November')).toContainText('remembered');
  await expect(txn(page, 'ORIGIN ENERGY')).not.toContainText('remembered');
  await expect(txn(page, 'ORIGIN ENERGY').locator('select option:checked')).toHaveText('Electricity & gas');
  expect(salaryCount).toBeGreaterThan(0);

  // Switching a remembered row to "Skip for now" forgets it
  await txn(page, 'Rent November').locator('select').selectOption('');
  await imp(page).locator('.sheet-head [data-apply]').click();
  await chooseFile(page, 'commbank-savings.csv');
  await expect(txn(page, 'Rent November')).not.toContainText('remembered');
  await imp(page).locator('.sheet-head [data-close]').click();

  // Forget all remembered matches
  await tab(page, 'settings');
  await expect(page.locator('[data-action=undo-imports]')).toBeVisible();
  await page.locator('[data-action=forget-rules]').click();
  await expect(page.locator('#toast')).toContainText('Remembered matches forgotten');
  await expect(page.locator('[data-action=forget-rules]')).toHaveCount(0);
});

test('undo bank imports also deletes the entries imports added, so they stop matching', async ({ page }) => {
  await openWithSample(page);
  await chooseFile(page, 'commbank-credit-card.csv');
  await txn(page, 'WOOLWORTHS').locator('select').selectOption('ignore');
  await imp(page).locator('.sheet-head [data-apply]').click();
  // Disney Plus, Google One and Kmart Bondi (the card payment is a transfer, not income)
  await expect(page.locator('#toast')).toContainText('added 3 payee groups');

  await tab(page, 'settings');
  await page.locator('[data-action=undo-imports]').click();
  const undo = page.locator('#undoImports');
  await expect(undo).toContainText('Payee groups added by imports (3) — switch off any to keep');
  await undo.screenshot({ path: test.info().outputPath('undo-imports.png') });
  await undo.locator('label', { hasText: 'Google One' }).locator('[name=del]').uncheck();   // keep this one
  await undo.locator('[data-undo]').click();
  await expect.poll(() => page.dialogs.at(-1)).toMatch(/Delete \d+ payments and 2 payee groups/);
  await expect(page.locator('#toast')).toContainText('Bank imports undone');

  await tab(page, 'entries');
  await expect(row(page, 'Disney Plus')).toHaveCount(0);
  await expect(row(page, 'Kmart Bondi')).toHaveCount(0);
  await expect(row(page, 'Google One')).toHaveCount(1);

  // Importing again: Disney is a suggestion again, not matched to anything; ignored rows come back
  await chooseFile(page, 'commbank-credit-card.csv');
  await expect(imp(page)).not.toContainText('already imported or ignored');
  await expect(imp(page).locator('.label-row', { hasText: 'Disney Plus' })).toContainText('Adding');
  await expect(txn(page, 'DISNEY PLUS').first()).not.toContainText('remembered');
  await expect(txn(page, 'WOOLWORTHS')).toHaveCount(1);
  await expect(txn(page, 'PAYMENT RECEIVED')).toHaveCount(1);                    // transfers come back too
  await expect(txn(page, 'GOOGLE').first().locator('select option:checked')).toHaveText('Google One'); // kept entry, matched by name
});

test('with no entries yet, any transaction can start a new entry', async ({ page }) => {
  await page.goto('/');
  await chooseFile(page, 'commbank-credit-card-padded.csv');
  const grocer = txn(page, 'GROCER 0412');
  await expect(grocer.locator('option[disabled]').first()).toHaveText('No payee groups yet');
  // Two purchases from the same shop share a row, and become a "no set schedule" entry
  await expect(grocer).toContainText('2 ×');
  await expect(grocer).toContainText('GROCER 0398');                     // listed under it
  await grocer.locator('select').selectOption({ label: '+ New payee group: Grocer' });
  await expect(grocer.locator('select option:checked')).toHaveText('+ New payee group: Grocer');
  // A one-off
  await txn(page, 'CAFE EXAMPLE').locator('select').selectOption({ label: '+ New payee group: Cafe Example' });
  // A recurring payee offers its schedule
  await txn(page, 'STREAMCO').first().locator('select').selectOption({ label: '+ New payee group: Streamco (monthly)' });
  await expect(imp(page).locator('.label-row', { hasText: 'Streamco' })).toContainText('Adding');
  await imp(page).locator('.sheet-head [data-apply]').click();
  // Grocer, Cafe Example, Streamco and Netloop (recurring, added by default); the card payment is a transfer
  await expect(page.locator('#toast')).toContainText('added 4 payee groups');

  await tab(page, 'entries');
  await expect(row(page, 'Netloop')).toContainText('Monthly');
  await expect(row(page, 'Grocer')).toContainText('No set schedule');
  await expect(row(page, 'Grocer')).toContainText('Last $82.10');
  await expect(row(page, 'Streamco')).toContainText('Monthly');
  await expect(row(page, 'Cafe Example')).toContainText('$4.50');

  // Moving Streamco's payee into another group: its monthly group (guessed by the import) goes too
  await editEntry(page, 'Streamco');
  await sheetPage(page, 'accounts');
  await page.locator('#sheet').getByRole('button', { name: /^Move Streamco/ }).click();
  await page.locator('#picker .pick-search').fill('Netloop');
  await page.locator('#picker [data-pick]', { hasText: 'Netloop' }).click();
  await expect(page.locator('#toast')).toContainText('“Streamco” removed (empty)');
  await expect(page.locator('#sheet[open]')).toHaveCount(0);                // its sheet closes with it
  await expect(row(page, 'Streamco')).toHaveCount(0);
});

test('unmatched: one row per payee; giving two payees the same name puts them together', async ({ page }) => {
  await openWithSample(page);
  await chooseFile(page, 'commbank-credit-card.csv');
  const google = txn(page, 'GOOGLE');
  await expect(google).toHaveCount(1);
  await expect(google).toContainText('3 ×');
  await expect(google).toContainText('−$13.47');
  await google.locator('summary').click();
  await expect(google.locator('.imp-sub')).toHaveCount(3);
  await expect(google.locator('.imp-sub').first()).toBeVisible();

  const nameIt = async text => {
    page.answers.push('Shopping');
    await txn(page, text).getByRole('button', { name: /^(Rename|Name)/ }).click();
  };
  await nameIt('KMART');
  await nameIt('WOOLWORTHS');
  const shopping = imp(page).locator('.imp-payee', { has: page.locator('.imp-name', { hasText: 'Shopping' }) });
  await expect(shopping).toHaveCount(1);
  await expect(shopping).toContainText('2 ×');
  await expect(google.locator('details')).toHaveAttribute('open', '');     // stays open across redraws
  await page.screenshot({ path: test.info().outputPath('import-payees.png'), fullPage: true });

  await shopping.locator('select').selectOption({ label: '+ New payee group: Shopping' });
  // Other payees can now be put in with it
  await expect(google.locator('optgroup[label="New in this import"] option', { hasText: 'Shopping' })).toHaveCount(1);
  await imp(page).locator('.sheet-head [data-apply]').click();
  await expect(page.locator('#toast')).toContainText('Logged');
  await editEntry(page, 'Shopping');
  await expect(page.locator('#payments .pay-row')).toHaveCount(2);
});

test('everything imports by default, each payee to its own entry', async ({ page }) => {
  await openWithSample(page);
  await chooseFile(page, 'commbank-credit-card.csv');
  await imp(page).locator('.sheet-head [data-apply]').click();       // no choices made at all
  await expect(page.locator('#toast')).toContainText('added 4 payee groups');  // Disney Plus, Google One, Woolworths, Kmart
  await tab(page, 'entries');
  for (const name of ['Kmart Bondi', 'Woolworths Sydney', 'Google One']) await expect(row(page, name)).toHaveCount(1);
  await expect(row(page, 'Everyday spending – CommBank credit card')).toHaveCount(0);

  // Next time, those payees go straight to their entries
  await chooseFile(page, 'card-with-refund.csv');
  await expect(txn(page, 'KMART').locator('select option:checked')).toHaveText('Kmart Bondi');
  await expect(txn(page, 'KMART')).toContainText('remembered');
});

test('very similar payees share an entry; others stay apart', async ({ page }) => {
  await openWithSample(page);
  await chooseFile(page, 'similar-payees.csv');
  const kmart = txn(page, 'KMART');
  await expect(kmart).toHaveCount(1);                                   // two towns, one row
  await expect(kmart).toContainText('2 ×');
  await expect(kmart.locator('select option:checked')).toHaveText('+ New payee group: Kmart');
  await expect(txn(page, 'UBER EATS').locator('select option:checked')).toHaveText('+ New payee group: Uber Eats');
  await expect(txn(page, 'UBER TRIP').locator('select option:checked')).toHaveText('+ New payee group: Uber Trip');
  await imp(page).locator('.sheet-head [data-apply]').click();
  await expect(page.locator('#toast')).toContainText('added 3 payee groups');
  await tab(page, 'entries');
  await expect(row(page, 'Kmart')).toContainText('$');
});

test('payees can be moved out of a catch-all later', async ({ page }) => {
  await openWithSample(page);
  await chooseFile(page, 'commbank-credit-card.csv');
  const everyday = 'Everyday spending – CommBank credit card';
  for (const t of ['KMART', 'WOOLWORTHS']) await txn(page, t).locator('select').selectOption({ label: everyday });
  await imp(page).locator('.sheet-head [data-apply]').click();
  await expect(page.locator('#toast')).toContainText('Logged');

  await editEntry(page, everyday);
  await expect(page.locator('#sheet .payee-row').first()).toBeHidden();     // payees are on the Accounts page
  await sheetPage(page, 'accounts');
  await expect(page.locator('#sheet .tab-panel.on')).toContainText('CommBank credit card');
  const payees = page.locator('#sheet .payee-row');
  await expect(page.locator('#sheet')).toContainText('Payees (');
  const before = await payees.count();
  await expect(payees.filter({ hasText: /^Kmart/ }).locator('.payee-bank')).toContainText('KMART');  // the bank's full wording
  await page.locator('#sheet .payee-row').first().locator('xpath=ancestor::section').screenshot({ path: test.info().outputPath('payees.png') });
  // Move Kmart into a group of its own: the picker offers to create one with the payee's name
  const moveBtn = name => page.locator('#sheet').getByRole('button', { name: new RegExp(`^Move ${name}`) });
  const picker = page.locator('#picker');
  await moveBtn('Kmart').click();
  await expect(picker).toBeVisible();
  await picker.getByRole('button', { name: /Create “Kmart Bondi”/ }).click();
  await expect(page.locator('#toast')).toContainText('Moved 1 payment to Kmart Bondi');
  await expect(picker).toHaveCount(0);
  await expect(page.locator('#sheet[open]')).toBeVisible();                // still here, ready for the next one
  await expect(page.locator('#sheet [role=tab][data-page=accounts]')).toHaveAttribute('aria-selected', 'true');
  await expect(moveBtn('Kmart')).toHaveCount(0);
  await expect(payees).toHaveCount(before - 1);
  await expect(page.locator('#sheet .payee-row')).not.toHaveCount(0);       // a catch-all lists even its last payee
  // Move Woolworths to an existing group: type to find it; the exact name picks it, not a new one
  await moveBtn('Woolworths').click();
  await picker.locator('.pick-search').fill('groc');
  await expect(picker.locator('[data-create]')).toContainText('Create “groc”');
  await picker.locator('.pick-search').fill('groceries');
  await expect(picker.locator('[data-create]')).toHaveCount(0);           // matches an existing group
  await picker.locator('.pick-search').press('Enter');
  // That was its last payee: the catch-all is empty, so it goes
  await expect(page.locator('#toast')).toContainText(`to Groceries · “${everyday}” removed (empty)`);
  await expect(page.locator('#sheet[open]')).toHaveCount(0);

  await tab(page, 'entries');
  await expect(row(page, 'Kmart Bondi')).toContainText('$');
  await expect(row(page, 'Groceries')).toContainText('Last $');
  await expect(row(page, everyday)).toHaveCount(0);
});

test('ambiguous dates: the user can switch the order and sees a preview', async ({ page }) => {
  await page.goto('/');
  await chooseFile(page, 'ambiguous-dates.csv');
  await expect(imp(page)).toContainText('Check the date order');
  await expect(imp(page)).toContainText('03/11/2026 → 3 Nov 2026');
  await imp(page).locator('[data-order=MDY]').click();
  await expect(imp(page)).toContainText('03/11/2026 → 11 Mar 2026');
});

test('a file that isn’t a statement is rejected with a clear message', async ({ page }) => {
  await page.goto('/');
  await tab(page, 'settings');
  await page.locator('#bankFile').setInputFiles({ name: 'notes.csv', mimeType: 'text/csv', buffer: Buffer.from('hello,world\nfoo,bar\n') });
  await expect.poll(() => page.dialogs.at(-1)).toContain('wasn’t recognised as a bank statement');
});

test('transfers: a card payment already imported as spending is taken out when the card is imported', async ({ page }) => {
  await openWithSample(page);
  // The savings statement on its own can't tell that this transfer paid off the card
  await chooseFile(page, 'savings-card-payoff.csv');
  await expect(txn(page, 'Transfer to xx1234').locator('select option:checked')).toHaveText('+ New payee group: Commbank App');
  await imp(page).locator('.sheet-head [data-apply]').click();
  await expect(page.locator('#toast')).toContainText('Logged 2 payments');

  // The card statement has the other side: +$250 a day later
  await chooseFile(page, 'commbank-credit-card.csv');
  await expect(page.locator('#impAccount')).toHaveValue('CommBank credit card');     // a new account
  const pay = txn(page, 'PAYMENT RECEIVED');
  await expect(pay.locator('select option:checked')).toHaveText('Transfer between my accounts');
  await expect(pay).toContainText('↔ CommBank account 19 Nov');
  await expect(imp(page)).toContainText('taken out of it');
  await imp(page).locator('.sheet-head [data-apply]').click();
  await expect(page.locator('#toast')).toContainText('1 transfer (1 taken out of spending)');

  // The entry the transfer had been given is gone (it was its only payment); the bakery's stays,
  // and the card payment isn't income
  await tab(page, 'entries');
  await expect(row(page, 'Commbank App')).toHaveCount(0);
  await expect(row(page, 'Bakery Example')).toContainText('$31.20');
  await expect(row(page, 'Other income – CommBank credit card')).toHaveCount(0);

  // Importing the savings file again doesn't bring the transfer back
  await chooseFile(page, 'savings-card-payoff.csv');
  await expect(imp(page)).toContainText('Nothing new in this file.');
  await imp(page).locator('.sheet-head [data-close]').click();

  // Undoing the card import puts that entry back as it was
  await tab(page, 'settings');
  await page.locator('[data-action=undo-last-import]').click();
  await expect(page.locator('#toast')).toContainText('Import undone');
  await tab(page, 'entries');
  await expect(row(page, 'Commbank App')).toContainText('$250.00');
});

test('refunds: money back from a shop goes with its purchases, not to income', async ({ page }) => {
  await openWithSample(page);
  await chooseFile(page, 'card-with-refund.csv');
  const kmart = txn(page, 'KMART');
  await expect(kmart).toHaveCount(1);                                   // purchase and refund share a row
  await expect(kmart).toContainText('2 ×');
  await expect(kmart).toContainText('−$25.50');
  await expect(kmart.locator('select option:checked')).toHaveText('+ New payee group: Kmart Bondi');
  await imp(page).locator('.sheet-head [data-apply]').click();
  await expect(page.locator('#toast')).toContainText('added 2 payee groups');  // Kmart Bondi, Cafe Example

  await editEntry(page, 'Kmart Bondi');
  const amounts = await page.locator('#payments .pay-row [name=payamount]').evaluateAll(inputs => inputs.map(i => i.value));
  expect(amounts.sort()).toEqual(['-12.00', '37.50']);
  await page.locator('.sheet-head button:has-text("Cancel")').first().click();
  await tab(page, 'entries');
  await expect(row(page, 'Other income – CommBank credit card')).toHaveCount(0);

  // Next time, they go there too
  await chooseFile(page, 'commbank-credit-card.csv');
  await expect(txn(page, 'KMART').locator('select option:checked')).toHaveText('Kmart Bondi');
});

test('undo last import: takes back only the latest import, and can be repeated', async ({ page }) => {
  await openWithSample(page);
  await chooseFile(page, 'commbank-credit-card.csv');
  await imp(page).locator('.sheet-head [data-apply]').click();
  await expect(page.locator('#toast')).toContainText('added 4 payee groups');   // Disney Plus, Google One, Woolworths, Kmart
  await chooseFile(page, 'card-with-refund.csv');
  await expect(page.locator('#impAccountPick')).toHaveValue('CommBank credit card');
  await imp(page).locator('.sheet-head [data-apply]').click();
  await expect(page.locator('#toast')).toContainText('Logged 3 payments');

  // Undo the second one: its payments go, the entries the first one added stay
  await tab(page, 'settings');
  const undoRow = page.locator('[data-action=undo-last-import]');
  await expect(undoRow).toContainText('card-with-refund.csv into CommBank credit card');
  await undoRow.click();
  await expect.poll(() => page.dialogs.at(-1)).toMatch(/This removes 3 payments and the 1 payee group it added \(Cafe Example\)\./);
  await expect(page.locator('#toast')).toContainText('Import undone');
  await tab(page, 'entries');
  await expect(row(page, 'Cafe Example')).toHaveCount(0);                    // from the second
  await expect(row(page, 'Woolworths Sydney')).toContainText('$23.40');      // from the first
  await editEntry(page, 'Kmart Bondi');
  await expect(page.locator('#payments .pay-row')).toHaveCount(1);           // its refund and purchase from the second are gone
  await page.locator('.sheet-head button:has-text("Cancel")').first().click();

  // The file can be imported again as new
  await chooseFile(page, 'card-with-refund.csv');
  await expect(imp(page)).not.toContainText('already imported or ignored');
  await imp(page).locator('.sheet-head [data-close]').click();

  // Undo the first one too: the entries it added go, and its transactions come back as new
  await tab(page, 'settings');
  await expect(undoRow).toContainText('commbank-credit-card.csv');
  await undoRow.click();
  await expect.poll(() => page.dialogs.at(-1)).toMatch(/the 4 payee groups it added \(.*Disney Plus.*\)/);
  await expect(page.locator('#toast')).toContainText('Import undone');
  await expect(undoRow).toHaveCount(0);
  await tab(page, 'entries');
  await expect(row(page, 'Disney Plus')).toHaveCount(0);
  await expect(row(page, 'Kmart Bondi')).toHaveCount(0);
  await chooseFile(page, 'commbank-credit-card.csv');
  await expect(imp(page)).not.toContainText('already imported or ignored');
  await expect(txn(page, 'PAYMENT RECEIVED')).toHaveCount(1);                 // the transfer comes back too
  await expect(txn(page, 'NETFLIX.COM').first()).not.toContainText('remembered');
});

test('balance column: checked against the amounts, and sets "Balance now"', async ({ page }) => {
  await openWithSample(page);
  await chooseFile(page, 'commbank-savings.csv');
  await expect(imp(page).locator('#impCheck')).toContainText('The amounts add up with the Balance column');
  await expect(page.locator('#impBalance')).toBeChecked();                   // no balance yet
  await expect(imp(page)).toContainText('$3,798.40 on 15 Nov');
  await imp(page).locator('.sheet-head [data-apply]').click();
  await tab(page, 'overview');
  await expect(page.locator('#balance')).toHaveValue('3798.40');
  await expect(page.locator('.balance-row')).toContainText('from the CommBank account statement');

  // A balance you type yourself isn't replaced by default
  await page.locator('#balance').fill('500');
  await page.locator('#balance').blur();
  await chooseFile(page, 'savings-card-payoff.csv');
  await page.locator('#impAccountPick').selectOption('CommBank account');
  await expect(page.locator('#impBalance')).not.toBeChecked();
});

test('money out shown as "+": the balances spot it and the signs are switched', async ({ page }) => {
  await openWithSample(page);
  await chooseFile(page, 'money-out-positive.csv');
  await expect(imp(page).locator('#impCheck')).toContainText('This file shows money out as “+”');
  await expect(imp(page).locator('[data-flip="1"]')).toHaveClass(/on/);
  await expect(txn(page, 'COFFEE CART')).toContainText('−$4.50');
  // Switching it back shows why
  await imp(page).locator('[data-flip="0"]').click();
  await expect(imp(page).locator('#impCheck')).toContainText('doesn’t add up with the amounts on 2 of 2 rows');
  await expect(imp(page).locator('#impCheck')).toContainText('It does with money out as “+”');
  await expect(txn(page, 'COFFEE CART')).toContainText('+$4.50');
});

test('several files at once: each has its own account, and transfers between them are paired', async ({ page }) => {
  await openWithSample(page);
  await tab(page, 'settings');
  await page.locator('#bankFile').setInputFiles([csv('savings-card-payoff.csv'), csv('commbank-credit-card.csv'), fixturePath('v1-2026-11-initial-release.json')]);
  await expect(imp(page)).toBeVisible();
  await expect.poll(() => page.dialogs.at(-1)).toMatch(/“v1-2026-11-initial-release.json” wasn’t recognised as a bank statement and will be left out/);
  await expect(imp(page).locator('h2')).toHaveText('Import 2 statements');
  await expect(page.locator('#impAccount')).toHaveValue('');                       // no accounts yet: name each one
  await expect(page.locator('#impAccount')).toHaveAttribute('placeholder', 'e.g. CommBank account');
  await expect(page.locator('#impAccount-1')).toHaveAttribute('placeholder', 'e.g. CommBank credit card');
  await nameAccounts(page);
  await expect(page.locator('#impCheck')).toContainText('The amounts add up');      // the savings file, on its own
  await expect(page.locator('#impCheck-1')).toHaveCount(0);                        // the card file has no balances

  // Paying off the card: both sides are in this import
  await expect(imp(page)).toContainText('Transfers between your accounts (2)');
  await expect(txn(page, 'Transfer to xx1234')).toContainText('↔ CommBank credit card 20 Nov');
  await expect(txn(page, 'PAYMENT RECEIVED')).toContainText('↔ CommBank account 19 Nov');
  // Unmatched payees get entries of their own, whichever account they're in
  await expect(txn(page, 'BAKERY').locator('select option:checked')).toHaveText('+ New payee group: Bakery Example');
  await expect(txn(page, 'KMART').locator('select option:checked')).toHaveText('+ New payee group: Kmart Bondi');
  // Matched rows need no attention
  await expect(imp(page).locator('.imp-matched > summary')).toContainText('nothing to do');
  await imp(page).locator('.sheet-head [data-apply]').click();
  await expect(page.locator('#toast')).toContainText('2 transfers');

  await tab(page, 'entries');
  await expect(row(page, 'Bakery Example')).toContainText('$31.20');
  await tab(page, 'settings');
  await expect(page.locator('[data-action=undo-last-import]')).toContainText('2 files into CommBank account, CommBank credit card');
});

test('several files: same kind of account over the same dates are two accounts; different months are one', async ({ page }) => {
  await openWithSample(page);
  await tab(page, 'settings');
  await page.locator('#bankFile').setInputFiles([csv('commbank-savings.csv'), csv('second-account.csv')]);
  await expect(page.locator('#impAccount')).toHaveAttribute('placeholder', 'e.g. CommBank account');
  await expect(page.locator('#impAccount-1')).toHaveAttribute('placeholder', 'e.g. CommBank account 2');  // 12–16 Nov overlaps 10 Aug – 15 Nov
  await imp(page).locator('.sheet-head [data-close]').click();
  await expect(page.locator('#sheet #import')).toHaveCount(0);                      // closed, and Settings redrawn

  await page.locator('#bankFile').setInputFiles([csv('commbank-savings.csv'), csv('savings-card-payoff.csv')]);
  await expect(imp(page)).toBeVisible();
  await expect(page.locator('#impAccount')).toHaveAttribute('placeholder', 'e.g. CommBank account');
  await expect(page.locator('#impAccount-1')).toHaveAttribute('placeholder', 'e.g. CommBank account');  // 18–19 Nov: the next statement
  // Only one statement can set "Balance now"
  await expect(page.locator('#impBalance-1')).toBeChecked();                        // the newer one
  await expect(page.locator('#impBalance')).not.toBeChecked();
  await page.locator('#impBalance').check();
  await expect(page.locator('#impBalance-1')).not.toBeChecked();
});

test('a long list of matches is folded away: nothing to do unless you want to review it', async ({ page }) => {
  await openWithSample(page);
  await chooseFile(page, 'many-matches.csv');
  const matched = imp(page).locator('.imp-matched');
  await expect(matched.locator('> summary')).toContainText('✓ 9 transactions going to 9 payee groups, nothing to do.');
  await expect(matched).not.toHaveAttribute('open', '');
  await expect(txn(page, 'NETFLIX').locator('select')).toBeHidden();
  await matched.locator('> summary').click();
  await expect(txn(page, 'NETFLIX').locator('select option:checked')).toHaveText('Netflix');
  await expect(matched.locator('> summary')).toContainText('Hide');
  // Stays open while you change things
  await txn(page, 'NETFLIX').locator('select').selectOption('');
  await expect(matched).toHaveAttribute('open', '');
  await imp(page).locator('.sheet-head [data-apply]').click();
  await expect(page.locator('#toast')).toContainText('Logged 10 payments');           // 8 matches (Netflix skipped), the gym and the corner shop
});

test('a statement the app doesn’t know: say which column is which, and it’s remembered', async ({ page }) => {
  await openWithSample(page);
  await tab(page, 'settings');
  const text = 'When,What,Spent,Received\n01/11/2026,COFFEE CART,4.50,\n02/11/2026,ACME REFUND,,10.00\n03/11/2026,COFFEE CART,4.50,\n';
  await page.locator('#bankFile').setInputFiles({ name: 'mybank.csv', mimeType: 'text/csv', buffer: Buffer.from(text) });
  const cols = page.locator('#columns');
  await expect(cols.locator('h2')).toHaveText('Which column is which?');
  await expect(cols.locator('.col-preview th').first()).toHaveText('When');
  await expect(cols.locator('[data-header]')).toBeChecked();
  await cols.locator('[data-ok]').click();
  await expect(page.locator('#colError')).toContainText('Choose the date');
  await cols.locator('[data-role=date]').selectOption({ label: 'When — 01/11/2026' });
  await cols.locator('[data-role=desc]').selectOption({ label: 'What — COFFEE CART' });
  await cols.locator('[data-split]').check();
  await cols.locator('[data-role=debit]').selectOption({ label: 'Spent — 4.50' });
  await cols.locator('[data-role=credit]').selectOption({ index: 4 });
  await cols.locator('[data-ok]').click();
  await expect(imp(page)).toBeVisible();
  await expect(imp(page).locator('.imp-cols')).toContainText('As you chose');
  await expect(imp(page)).toContainText('3 transactions');
  await expect(imp(page)).toContainText('+$10.00');
  await page.locator('#import [data-close]').click();

  // the same layout again: read straight away
  await page.locator('#bankFile').setInputFiles({ name: 'mybank-2.csv', mimeType: 'text/csv', buffer: Buffer.from(text) });
  await expect(imp(page)).toBeVisible();
  await expect(page.locator('#columns')).toHaveCount(0);
  // and a known bank's file can have its columns changed too
  await imp(page).locator('[data-columns]').click();
  await expect(page.locator('#columns [data-role=date]')).toHaveValue('0');
  await page.locator('#columns [data-cancel]').click();
  await expect(imp(page)).toBeVisible();
});

test('NAB statements are recognised, dates like “18 Nov 26” included', async ({ page }) => {
  await openWithSample(page);
  await tab(page, 'settings');
  await page.locator('#bankFile').setInputFiles(csv('nab.csv'));
  await expect(imp(page)).toBeVisible();
  await expect(imp(page).locator('.imp-cols')).toContainText('NAB layout');
  await expect(imp(page)).toContainText('3 transactions · 3 Nov – 18 Nov');
});

test('Up Bank: connect with a token, refresh, review, and only new transactions next time', async ({ page }) => {
  // A pretend Up API: two accounts, three settled transactions (one a transfer to the saver)
  const seen = [];
  const tx = (id, acct, createdAt, value, description) => ({ id, attributes: { status: 'SETTLED', description, rawText: null,
    amount: { value }, createdAt }, relationships: { account: { data: { id: acct } } } });
  let txns = [
    tx('1', 'spend', '2026-11-18T09:14:02+11:00', '-86.40', 'Woolworths'),
    tx('2', 'spend', '2026-11-17T06:01:55+11:00', '-200.00', 'Transfer to Rainy Day'),
    tx('3', 'saver', '2026-11-17T06:01:56+11:00', '200.00', 'Transfer from Spending'),
  ];
  await page.route('https://api.up.com.au/**', route => {
    const url = new URL(route.request().url());
    seen.push({ path: url.pathname, auth: route.request().headers().authorization, since: url.searchParams.get('filter[since]') });
    if (route.request().headers().authorization !== 'Bearer up:yeah:good') return route.fulfill({ status: 401, json: { errors: [] } });
    if (url.pathname.endsWith('/util/ping')) return route.fulfill({ json: { meta: { id: 'x', statusEmoji: '⚡️' } } });
    if (url.pathname.endsWith('/accounts')) return route.fulfill({ json: { data: [
      { id: 'spend', attributes: { displayName: 'Spending', accountType: 'TRANSACTIONAL', balance: { value: '1913.60' } } },
      { id: 'saver', attributes: { displayName: 'Rainy Day', accountType: 'SAVER', balance: { value: '5200.00' } } }], links: { next: null } } });
    if (url.pathname.endsWith('/transactions')) return route.fulfill({ json: { data: txns, links: { next: null } } });
    return route.fulfill({ status: 404, json: {} });
  });
  await openWithSample(page);
  await tab(page, 'settings');
  await page.locator('[data-action=open-up]').click();
  await page.locator('[data-up-connect]').click();
  await expect(page.locator('#upError')).toContainText('Paste your personal access token');
  await page.locator('#upForm [name=token]').fill('up:yeah:good');
  await page.locator('[data-up-connect]').click();

  await expect(imp(page)).toBeVisible();
  await expect(imp(page).locator('h2')).toHaveText('Import 2 statements');
  await expect(imp(page)).toContainText('Up, settled transactions · balance $1,913.60');
  await expect(page.locator('#impAccount')).toHaveValue('Up Spending');            // named for the Up account
  await expect(imp(page)).toContainText('transfer');
  await page.locator('#import .sheet-head [data-apply]').click();
  await expect(page.locator('#toast')).toContainText('Logged');
  expect(seen.find(s => s.path.endsWith('/transactions')).since).toBeTruthy();

  // the token isn't in the app's data or a backup
  const stored = await page.evaluate(() => new Promise(resolve => {
    const req = indexedDB.open('budget-pwa', 1);
    req.onsuccess = () => { req.result.transaction('settings').objectStore('settings').get('settings').onsuccess = e => resolve(e.target.result); };
  }));
  expect(JSON.stringify(stored)).not.toContain('up:yeah');
  expect(stored.accounts.find(a => a.key === 'Up Rainy Day')).toMatchObject({ kind: 'savings', balance: { amount: 5200 } });

  // again: nothing new
  await tab(page, 'settings');
  await page.locator('[data-action=up-refresh]').click();
  await expect(page.locator('#toast')).toContainText('nothing new');
  // one more transaction: just that one
  txns = [...txns, tx('4', 'spend', '2026-11-20T12:00:00+11:00', '-14.99', 'Netflix')];
  await page.locator('[data-action=up-refresh]').click();
  await expect(imp(page)).toBeVisible();
  await expect(imp(page).locator('h2')).toHaveText('Import statement');
  await expect(imp(page)).toContainText('Netflix');
  await expect(imp(page)).toContainText('Import 1 payment');                        // the others came in last time
  await page.locator('#import [data-close]').click();

  // disconnect forgets the token
  await page.locator('[data-action=open-up]').click();
  await page.locator('[data-up-disconnect]').click();
  await expect(page.locator('#upForm')).toBeVisible();
  expect(await page.evaluate(() => localStorage.getItem('budget-up-token'))).toBeNull();
});
