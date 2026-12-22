# Release notes

Each version is when it was built: year, month, day, hour and minute (US Eastern time), such as 26.12.08.08.09.

## 26.12.22

- **Plan history**: the file keeps earlier versions of your plan, about one for every 15 minutes of editing, the newest 30. File settings lists them, and **Restore** puts one back without touching the ledger. The plan it replaces is kept too, so a restore can be undone the same way.
- **Stronger passwords**: a new password needs at least 10 characters, with a meter showing how strong it is, and **Suggest a passphrase** offers five random words. New files and new passwords take longer to guess, so opening an encrypted file takes about half a second longer. A file keeps its old protection until you change its password.
- **Nothing left unencrypted**: turning encryption on now clears the old, unencrypted data out of the file. The app also offers to delete the browser's backups from before encryption was on. A new password or recovery key likewise clears the old one out of the file. The privacy help now says what the file leaves visible without the password: how many records it has, when they changed, and the computers' names, but no names or amounts.
- **The 10% early withdrawal tax**: before 59½, the plan adds the 10% additional tax on withdrawals from a traditional IRA or 401(k) and on a Roth's earnings. Exceptions: a 401(k) after leaving work in or after the year you turn 55, inherited accounts, and accounts a survivor took over. A Roth pays out contributions before earnings; its **Cost basis** column holds what you put in (blank means the whole balance). Every withdrawal strategy uses money without the tax first.
- **Tax corrections**:
  - Tax-free municipal interest no longer adds to the 3.8% net investment income tax, or to the senior deduction, the state and local tax cap and the child tax credit. It still counts for Medicare premiums (IRMAA).
  - Self-employment tax starts at $400 of net earnings.
  - A January 1 birthday counts as 65 a year early for the standard deduction, as the IRS says.
  - In the budget's estimated tax, business expenses now reduce self-employment income, so only the net profit is taxed.
  - A higher-tax future now raises the 15% and 20% capital gains rates too.
- **Withdrawals near limits**: the plan now avoids drawing just past the marketplace health premium credit's cutoff when a smaller withdrawal covers the spending. Roth conversions now stay below the Medicare premium (IRMAA) threshold they aim for, where before they could go a dollar over.
- **Backups**: the browser keeps its newest 5 backups and one for each of the last 14 days, so a busy day no longer pushes out earlier days. If a backup to the backup folder fails (a full or unplugged drive), the next close tries again the same day.
- **Changes another computer refused**: if this computer's changes couldn't be saved to the file and can't be kept in the browser's backups either, the app says so and keeps asking until you save them as a copy or choose **Discard my changes**. The same happens when you close the file. **Move to the backup folder** won't move a conflict copy when the backup folder is the file's own folder.
- **Safer files and exports**: a file from someone else that contains anything this app never writes isn't opened. Text in CSV exports that starts like a spreadsheet formula gets a leading apostrophe, so it can't run as a formula when you open the export.
- **Copy diagnostics** now lists more failures that happened in the background, such as reloading the other computer's changes or a failed backup.
- **Goals**: the goal list is in date order, soonest first. In it and in other tables, a text column after a number column no longer touches it.

## 26.12.15

- **Calculator**: the calculator button at the top right, left of the settings gear, opens a calculator line below the section tabs, on any page. Type a calculation such as 2*300.45 + 567.12 (with "$" and commas if you like) and the answer shows at the right, or what's wrong with the calculation. **Copy to clipboard** copies the answer, without commas, and closes the line; the X, Escape or the button again closes it. See the how-to **Work out an amount**.

## 26.12.14.18.12

- **Date pickers in forms**: date fields in forms and dialogs (report periods, transaction search, an account's dates, Setup) take a typed date or shortcut keys, with a calendar button at the end (Alt+↓ opens it). Month fields open a month picker.
- **Faster transaction entry**: the new transaction dialog has **Save and add another** (Enter) and **Save and close**. Small arrows beside the calendar move the date a day later or earlier (so do + and −). A new transaction starts on the date of the last one you added in that register.
- **Repeat the prior transaction**: after you choose a vendor, this copies the description, accounts and amounts of that vendor's last transaction in the register, keeping your date and number. It turns off once you change anything else.
- **Backups when you close the app**: closing the window or the browser with a file open now writes the browser backup and the backup-folder copy, as File › Close does, if the file changed since its last backup.
- **People by name**: the adults' names replace "Person 1" and "Person 2" in owner, heir and beneficiary choices, the account editor, the Role map and its problems, Console levers, the Social Security columns in Results and the Family panel. New starter accounts carry the names too, such as "Salary (Pat)"; rename existing accounts to change theirs.
- **Transaction search keeps what you type**: changing one filter no longer clears the words you were typing in another.

## 26.12.14.15.46

- **Accounts in the plan follow the ledger**: change an account's role and every scenario follows at once. An IRA changed to a deferred annuity is a deferred annuity in the plan, keeping its return and fee; a note on Accounts in the plan says what changed, with **Save in its new kind**. An account changed to a role the plan doesn't model leaves the plan.
- **Every account is in every scenario**: each ledger account in a role the plan models is in every scenario. A plan converted from the older retirement app used to take only the accounts it started with, so accounts whose roles were set later were missing. To keep an account out of one scenario, turn off its new **In this scenario** column (Debts, Other income and Work and pay already had one).
- **Your plan is upgraded when you open the file**: for a plan that took only its own accounts, the upgrade leaves every other account out, so your results don't change, and a notice lists them by scenario. Turn on **In this scenario** for the ones you want in the plan, on Accounts in the plan and the other Setup pages. After the upgrade, earlier versions of the app can't open the file: update both computers.

## 26.12.14

- **Share a file between two computers**: keep the file in a OneDrive folder (or Google Drive, Syncthing or a shared folder) that's on both computers, and one computer edits it while the other shows it read-only. The read-only one says who is editing and when they last used it, and shows their changes within about half a minute. The new how-to **Share a file between two computers** says how to set it up.
- **Handing the file over**: a computer that hasn't been used for 15 minutes saves and hands the file over, and the other takes it as soon as someone uses it there. **Ask to edit** asks the editing computer for it: it hands over at once if no one is using it, and otherwise asks there (**Keep editing** or **Hand over**), handing over if no one answers within two minutes. **Take over now** takes it from a computer that's asleep or off.
- **Sharing settings**: File settings has a new section, **Sharing with another computer**: this computer's name (shown on the other), how long before it hands the file over (or never), whether to take the file when it's free, and **Allow the folder…**, which asking to edit and finding conflict copies need. Do it on both computers.
- **No saving over the other computer's work**: a computer that lost the file while it was asleep doesn't save over it when it wakes. It waits up to a minute for the sync service to catch up before it saves; then, if the other computer has the file, it turns read-only with the other's version, keeps its own latest changes in the browser's backups, and offers **Save my changes as a copy…**.
- **Conflict copies**: if both computers edited at once, offline, the sync service keeps both versions under two names. The app warns when it finds one in the folder, with **Open read-only**, **Move to the backup folder** and **Ignore**. It doesn't merge them.
- **"Open anyway" is gone**: a file another computer or tab is editing opens read-only instead. Update both computers: an earlier version only warns that the file is open elsewhere.

## 26.12.12

- **Deferred annuities**: give an account the **Deferred annuity** role, with its owner, its investment in the contract (the premiums paid, its basis) and its yearly fee, and it's in the plan like any savings account: in Accounts in the plan, the balance fan and Results. Withdrawals come after the brokerage account in the usual order. They're taxed gains first, with a 10% additional tax before 59½, and the gain counts toward the 3.8% net investment income tax. Heirs pay tax on what's left of the gain. South Carolina taxes the gain without the retirement deduction.
- **Annuitizing an account**: an Annuity income account can be **Paid for by** a deferred annuity, traditional IRA or traditional employer plan, with the amount used and the quote's premium. In the month of the first payment the plan moves that money out of the account, so nothing is counted twice. It scales the payment if less is there than the quote assumed. Payments are taxed as the money would have been: a traditional account's in full, a deferred annuity's by the exclusion ratio until its basis is recovered. Other income says "Paid for by …", Accounts in the plan says when the money leaves, and the Role map flags an annuity whose tax facts disagree with its link.
- **Annuity decisions**: a linked annuity can carry a choice still to make, as a pension can: **Keep the account**, or annuitize it on one of your quotes, each with its monthly payment, first payment, survivor share and premium. The Console compares them on the same paths and recommends one. Explain says what keeping means and the age at which each quote's payments pay back the money it uses. **Choose** writes the decision to the account.
- **The sample "Chris and Pat: near retirement"** has a variable annuity with this choice, and a new how-to, **Plan an annuity**, says which role to use when.
- **Your plan is upgraded when you open the file**. After that, earlier versions of the app can't open it.

## 26.12.10.18.19

- **One date per transaction**: a transaction has a single date, the one on the bank or card statement. The register, balance checks, reports and budget actuals all use it. The Cleared field, the Cleared filter in transaction search, and the review queue's "Not cleared" list are gone.
- **Your ledger is upgraded when you open the file**: each transaction keeps the later of its two dates. Registers, balances and balance checks don't change; a report or budget month can, for a transaction that cleared in a later month than it was entered. After the upgrade, earlier versions of the app can't open the file.
- **Import uses the bank's date**: a separate purchase date in an OFX or CSV file isn't used, and a CSV mapping no longer has a "Transaction date" column.
- **A check entered before it cleared moves to the bank's date** when you import the statement, so your balance checks agree with it. The preview says "Moves from … to …"; tick **Keep my date** to leave it. A check is matched by its number for up to 90 days. Undo takes back the move with the import.

## 26.12.10

- **A plan saved by an earlier version can't be opened**: plans saved by 26.12.09.12.15 or earlier aren't upgraded any more; the app says so when it opens one.
- **The home comes from its account**: its value is the home account's balance and its basis the account's cost basis, and its property tax, insurance, upkeep and HOA dues come from the budget. Home shows them as the ledger's, a scenario can override each, and **Save to the account** writes a new basis to the account. Without a home account, the home is planned with its own value and basis.
- **Other real estate**: each other-real-estate account is a property in the plan, with its value, basis, costs and rent from the ledger and budget. A rental's rent is taxed less its costs, a sale's gain is figured from the basis, and its proceeds go to the account you choose. Results count it in "Home + real estate".
- **Pensions, annuities and other income come from their accounts**: an account with its monthly payment and first payment is a pension or annuity in the plan, and an other-income account with its yearly amount is income taxed by its role. Other income shows them as the ledger's, a scenario can override or leave one out, and once payments start it compares what came in with what the plan expects.
- **Pension decisions**: a pension can carry a choice still to make, among a lump sum, single life and joint and survivor options. The Console compares the options, recommends one with Explain (what each leaves, what the survivor keeps, when each annuity breaks even against the lump sum), and **Choose** writes it to the account. Other income edits the options.
- **Pay and saving come from paycheck templates**: a paycheck has a frequency, an adult's pay is their paychecks' gross pay, and saving from pay is the template's lines to retirement and HSA accounts. **Work and pay** replaces Work and Projected earnings. A scenario can still set its own pay or override a share.
- **Goals and the budget**: a goal can save from the budget, its yearly amount from the budget's lines into its funding accounts. An earmark can be linked to a goal, and the goal shows this year's actual saving beside the plan's. Starting a year's budget offers each goal that spends that year as a line. One-time expenses are goals now.
- **Spending** (Setup) is the budget's planning groups, with each group's figure from Next Year's budget or the scenario's own, and dated spending changes on a timeline: an amount a year or a percent of a group or an account, from a start to an optional end. What's modeled elsewhere (taxes, health care, the home, goals) is listed beside them.
- **Setup follows the order of work**: Household (family, accounts and categories, the Role map, vendors, paychecks), then Building Years, then Retiring Years. A red mark follows the fact: a problem with an account's role marks the Role map and the page that reads that account. Home's **Getting started** is in four steps (the ledger, the budget, goals, retirement), and onboarding ends with a Retirement step.
- **Loan interest and home costs aren't counted twice**: the budget's lines for them are now the debts' and the home's, not spending as well.

## 26.12.09.12.15

- **Debts come from your loans**: every loan in the ledger is a debt in the plan, the mortgage among them, with its balance from the ledger and its rate and payment from the account (Role map). **Debts** lists them; a scenario can override a balance, rate or payment, **Use the ledger's** goes back, and **Save to the account** writes a new rate or payment to the loan for every scenario. Debts that don't exist yet, such as a future car loan, are listed after them as planned debts.
- **The mortgage is on Debts**: Home no longer has mortgage fields. It shows when the mortgage is paid off and links to Debts, where its extra principal is set too.
- **A loan without a rate or payment** is left out of the plan until they're entered, with a warning on Debts and in the Role map. A credit card can have a payment: with a rate and a payment it's a debt; without them it's paid in full each month.
- **Loan interest isn't counted twice**: interest the budget plans on student and other loans used to count as spending while the plan's debts paid it too. Now only the debts pay it.
- **Your plan is upgraded when you open the file**: each debt and the mortgage is linked to its loan account. A figure that differs from the account's is kept as an override in its scenario, a loan the plan didn't include is left out of it, and a note says so.
- **Signing in again works**: after "Your sign-in to the app's site has expired", **Sign in** used to come back to the same notice, and the app couldn't update. If you're stuck there, see "Sign-in and the installed app" in the setup notes, or ask whoever invited you.

## 26.12.09

- **New words**: Setup says **Accounts in the plan**, **Other income** (pensions and annuities, and other income) and **Spending** (needs and wants). The Console's levers say "Spending on needs" and "Spending on wants", and Results says Spending. The glossary points from the old words to the new.
- **Accounts in the plan** shows every ledger account the plan uses, with this scenario's returns and fees, then each starting balance as the ledger has it, with its account and date. **Override in this scenario** replaces a balance for one scenario, and **Use the ledger's** goes back. Planned accounts, ones that don't exist yet, are listed after them. Before, an account taken from the ledger could show a balance of $0 here.
- **Your plan is upgraded when you open the file**: a balance you'd typed in that matches the ledger's now comes from the ledger. One that differs is kept as an override in its scenario, and a note says so. Your results don't change.
- **A goal's "Funded from"** shows the account's starting balance from the ledger, and the Console counts the ledger's accounts toward "At least one account".
- **Tables**: a read-only cell is easier to read while it's selected.

## 26.12.08

The first version on the web at provisionlens.emmenwood.com, for the people invited to it.

- **Setup in one place**: households, work, accounts and categories, vendors, paychecks, every plan item and the file's settings are under Setup, grouped into Building Years and Retiring Years, each with its icon and a red ! until it's filled in. Accounts and vendors save when you leave the page, with Reset to undo.
- **Building Years Results** focus on the working years: wages, saving, taxes saved, debt and interest, readiness for retirement, and a Limits used tab. Retiring Years Results keep to retirement. Both Consoles and both Results pages have titles and summaries.
- **Past** has its pages in groups (Records, Statements, Net Worth, Spending, Income and Saving) with a list on the left, like Setup.
- **Registers** work as in Checquery: a pencil to edit a row and an X to close it, the Account column before Vendor or description, "-- Split --" for splits, split lines with a debit or credit each and the register's own total worked out, placeholders that fit the account, and a checkbox to confirm a balance.
- **Revalue** appears only for homes, other real estate and vehicles. Investment gains are recorded as income, so they count as market change.
- **Tables** look alike across the app: quiet report tables, compact tables in cards, and blue-headed tables where you type. Every column has a heading.
- **Icons** for every page, in the menus and beside page titles; section tabs with their own colors.
- **No file open**: one button reopens the last file.
- **One kind of file**: the app opens only `.plens` files; the Checquery and household YAML imports are gone.
- **Payroll taxes** can be one shared account or one per person, and a mortgage payment is principal and interest only.
- **Updates**: the version is now when the app was built. If your sign-in to the site has expired, the app says so and offers to sign you in again, so updates can arrive.

## 0.1.0

The first version for family and friends.

- **Your money in one file**: an encrypted `.plens` file on your computer, saved as you work, with a recovery key, rolling backups and a backup folder. No server, no account.
- **Past**: registers for every account, bank and card file import (OFX, QFX, CSV), balance checks, a review queue, and the ledger reports: balance sheet, income statement, net worth, spending, cash flow, savings rate, investments, debt, taxes, vendors and giving.
- **This Year and Next Year**: budgets with patterns, budget vs. actual, the year-end forecast, cash flow against a floor, sinking funds and upcoming bills; next year’s budget feeds the plan.
- **Goals**: every kind of goal, from an emergency fund and college to a house, a career break, giving pledges and a legacy, on one timeline with the chance each is funded.
- **Building Years**: pay, saving from it with employer match and IRS limits, debts, self-employment, the saving waterfall, rent vs. buy and the earliest retirement date.
- **Retiring Years**: when to claim Social Security, withdrawals, Roth conversions, taxes, IRMAA and Medicare, through thousands of simulated futures.
- **Getting started**: eight sample households to try, a guided setup, a checklist on Home, help on every page (F1) and a glossary.
