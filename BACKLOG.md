# Backlog

Ideas and work for the Budget app, roughly in priority order. Move items up and down as priorities
change. When something ships, move it to **Done** with the date.

Size: **S** is about an hour, **M** is an afternoon, **L** is several sessions.

## Next up

| # | Item | Size | Why |
|---|------|------|-----|
| 1 | **Groups, next steps** ([docs/DESIGN.md](docs/DESIGN.md) section 8): choose a payee and account for payments logged by hand; archive groups and accounts; "Where it goes" by payee, account or method; Balance now as the total of chosen accounts | M | The parts of the design not built in the first round |

## Soon

| # | Item | Size | Why |
|---|------|------|-----|
| 7 | **This year vs last year.** Compare each month with the same month a year ago on the chart, or as a list | M | Fits the main goal: seeing how the budget changes |
| 9 | **Backup reminders based on changes.** Remind after N changes since the last backup, not only after 30 days | S | Less data at risk after a busy week |
| 10 | **Help and "What's new".** A short first-run guide, and a note after an update explaining new features | S | New features are easy to miss |

## Later

| # | Item | Size | Notes |
|---|------|------|-------|
| 11 | **Face ID / passcode lock** on opening | M | Possible with WebAuthn. A lighter lock than a banking app's |
| 13 | **Bank import, next steps:** a "which column is what" screen for unusual CSVs; presets for NAB, Westpac, ANZ, ING and Up; the Up Bank personal API for one-tap refresh; keep *Undo last import* history in backups | M | The basic importer is done (see Done) |
| 14 | **Savings goals**: target, date and progress | M | |
| 15 | **Push notifications** for bills due or notice deadlines | L | iPhone Home Screen apps support web push, but it needs a small server |
| 16 | **iCloud sync (CloudKit)** across devices | L | Needs an Apple Developer account ($99/yr). Today's iCloud Drive backups work without it |

## Housekeeping

- Accessibility pass: VoiceOver labels on icon buttons and on amounts ("minus 86 dollars 40"), and the order of the segmented controls. (Muted-text contrast is fixed by the Ledger colours.)
- Ledger, still to do: primary buttons fit their text on a computer, the side rail at tablet width (768px), and inline links at 44px.
- Real-iPhone checklist before big releases: date pickers, the share sheet, Home Screen install, dark mode, and the notch/home-bar spacing.

## Not possible in a web app (for reference)

- Home Screen widgets, Siri shortcuts, and reading bank data directly. These would need a native app, e.g. this PWA wrapped with Capacitor and sent through the App Store.

## Done

| Date | Item |
|------|------|
| 2026-12-05 | **Ledger look**: the Ledger design system's colours (green, light and dark), Atkinson Hyperlegible fonts with amounts in its mono face, money out in ink with red kept for overdue and over budget, nothing under 13px, 44px tap targets, focus rings on form rows, reduced motion, and "Wed 18 Nov" / Today / Yesterday in the Transactions list |
| 2026-11-30 | **Add to Calendar** (Settings): contract notice and end dates, and bills paid quarterly or less often, as a calendar file with reminders |
| 2026-11-30 | **Duplicate payee group** (set up the same way, starting today, without its payments) and **shorter payment logs** (the newest 12, with *Show all*) |
| 2026-11-30 | **Set aside** on the Overview: what to put aside a month for bills paid quarterly or less often, how much by now, and what's due in the next 60 days |
| 2026-11-30 | **Edit in place** (D7): category, amount and tags in the Payee groups table on a computer, with Undo; a new amount applies from today |
| 2026-11-30 | **Skip a payment** (from *To pay* or a payee group's Summary), with Undo: not due, forecast or counted until payday |
| 2026-11-21 | First version: entries, price history, Overview chart, offline, backup to iCloud Drive |
| 2026-11-21 | Tags and the tag filter. Secret-protection hooks. Old backups keep working (schema versions + tests) |
| 2026-11-21 | Frequency changes in history (format v2). Fixes from the on-screen check |
| 2026-11-21 | Manage labels, consistent spellings, tidy tags |
| 2026-11-21 | Payment log, amount varies, manual payments / To pay, your share, notice periods |
| 2026-11-21 | Biggest changes, Month/Year view, budgets, until payday, CSV export |
| 2026-11-21 | Amount varies without a fixed amount (format v3). Removed stray focus boxes |
| 2026-11-21 | Browser tests in the repo (Chromium + WebKit, offline, start-up upgrade, Australia/Sydney time) running on GitHub. Fixed "Last backup" showing the UTC date. Region-specific payment methods (AU: BPAY, PayID; US; CA; NZ; UK) |
| 2026-11-21 | Bank statement import (CommBank CSV + header-row files): matching, remembered payees, no duplicates, recurring detection |
| 2026-11-21 | Bank import: card payees grouped by merchant, ignoring the town after it (e.g. Superloop "BRISBANE" vs "1800 number" was split in two) |
| 2026-11-21 | Bank import: hand-logged payments are updated (bank date and amount) instead of duplicated; pick previous accounts; rename accounts safely |
| 2026-11-21 | Bank import: your own names for payees (used for display and matching); payment notes shown in the payment log |
| 2026-11-21 | Bank import: stricter amount-only matching (exact, ±3 days), only deliberate choices remembered, Forget remembered matches, Remove imported payments |
| 2026-11-21 | Bank import: matching on name, amount and date together, with the matched signals shown on each row |
| 2026-11-21 | Undo bank imports: also deletes entries that imports added (choose which to keep) and clears the ignored list |
| 2026-11-21 | "Variable (no set schedule)" frequency (format v4) |
| 2026-11-21 | Bank import: "+ New entry" from any transaction; "No entries yet" in empty lists |
| 2026-11-22 | Bank import: everything imports by default (recurring payees get entries; the rest go to an "Everyday spending" catch-all per account); Payees → Move to… on entries |
| 2026-11-22 | Bank import: unmatched transactions shown one row per payee; same name or same new entry puts payees together |
| 2026-11-22 | Bank import fixes: a "Value Date" column is never read as the amount; preferred column names win (Transaction Date, Description); CR / DR amounts |
| 2026-11-22 | Bank import: transfers between your own accounts (card payments, savings) aren't counted as spending or income, and are taken out of a catch-all when the other side turns up; refunds go with the payee's purchases instead of income |
| 2026-11-22 | Bank import: Undo last import (steps back through the last 5); amounts checked against the Balance column, "money out is +" files spotted and switched, newest balance sets "Balance now" |
| 2026-11-22 | Bank import: several files at once (own account/check each, transfers paired between them); matched rows grouped and folded away; ignored list keeps the newest transactions (20,000) instead of silently dropping recent decisions; balance check skips blanks |
| 2026-11-22 | Entries split into three pages — Summary (key figures + settings), Transactions (payment log), Accounts (per bank account totals + payees with Move to…); imported payments now record their account |
| 2026-11-23 | Accounts, payees and groups (format v5): entries are called groups; Settings → Payees (rename, group, merge spellings, ignore / transfer) and Settings → Accounts (type, balance, this month, transactions); the group picker (pick or type a new name) on imports, Move to… and single payments; similar payees suggested for an existing group; payment method per payment and breakdowns on each group; budgets and "Where it goes" by group; deleting a group keeps its imported payments in Ungrouped; payees and accounts in backups and the spreadsheet export |
| 2026-11-23 | Layout for computers: sidebar instead of the bottom tabs, two-column Overview, Groups and Settings, a wider chart drawing and edit sheet, hover states. Fixed the clipped calendar icon on desktop date boxes |
| 2026-11-22 | Design for accounts, payees and groups agreed ([docs/DESIGN.md](docs/DESIGN.md)). `js/app.js` split into one file per screen (no change in behaviour) |
| 2026-11-22 | Bank import: every unmatched payee gets an entry of its own (no more Everyday spending by default); very similar payees share one; transfers are taken out of those entries too. Payment log: signed amounts with ±, credits in green, "Received" / "Paid back" on income |
| 2026-11-26 | Smarter schedules: stricter recurring detection (3+ payments, refunds and stopped ones left out); Variable estimates over 12 months, only after 3 payments, and *Don't forecast* for projects; Overview "Check these groups" for bills that stopped and Variable groups paid on a schedule; Settings → Tidy up groups (merge duplicates, suggested categories, new *Eating out* category). Bank import: you name or choose each statement's account unless it's recognised; DD/BPAYN methods; better shop names; import notes follow the group's payee |
| 2026-11-29 | **Split one payment** across payee groups (from its sheet), e.g. a gift card in a grocery shop; Join back; parts keep the bank transaction so they're never imported again |
| 2026-11-29 | **One payment's sheet** (click a payee on Transactions): your own note and your share of just that payment; the figures, search and export use them |
| 2026-11-29 | **Tags on single payments**: *Tag…* on Transactions; they count in the tag filter, "Where it goes" by tag, tag budgets and the export |
| 2026-11-29 | **Undo** after moving payments (*Move to…* on Transactions) or payees (*Put in payee group…* on Payees) |
| 2026-11-29 | **Side panel**: a payee group opens beside the Payee groups table on a computer, with ↑/↓ to step through them |
| 2026-11-29 | **Undo** after deleting a payment, a category, method or tag, or a budget (as well as a payee group) |
| 2026-11-29 | **Chart details on hover**: point at a month on the Overview or a payee group's chart to see its figures |
| 2026-11-28 | **Keyboard shortcuts** (`?` lists them), **Undo** after deleting a payee group, and **drop a file anywhere** to import a statement or backup |
| 2026-11-27 | **Accounts page** on a computer: type, balance, money out and in this month, payments, and a click through to its payments on Transactions |
| 2026-11-27 | **Payees page** on a computer: a sortable table with several payees put in a payee group, ignored or marked as transfers at once |
| 2026-11-27 | Payee groups as a sortable table on a computer (D1); Payees and Accounts in the sidebar (D3) |
| 2026-11-27 | **Transactions** tab: every payment in one table with search, period and filters, sortable columns on a computer, and *Move to…* for several payments at once; *By payee group* compares what's logged with what the Overview counts. Overview figures (Income, Expenses, budgets, Where it goes, a chart month) open their payments |
| 2026-11-27 | User guide decisions: *Groups* are now *Payee groups*; *Variable* is now *No set schedule* (so it isn't confused with *Amount varies*); a **12 mo** view of what the last 12 full months came to, beside the year at today's rates; Settings → Budgets mentions payee-group budgets |
