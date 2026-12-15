# Proposal: missing and partial features, 2026-12-15

Features that ProvisionLens lacks or has only in part, found while reviewing the whole system
(`docs/code-review-2026-12-15.md`) and from the requirements' deferred decisions and "Later" items. Each proposal says
what exists now, what to add, and roughly how big it is (S: a task, M: two or three tasks, L: a phase). They are
grouped by theme and ranked within each theme; a suggested order is at the end.

Out of scope by decision (requirements §1.4) and not reopened here: a server, cloud sync and bank connections; phones
and tablets for editing; businesses other than a sole proprietorship; multiple currencies.

---

## 1. Retirement and tax accuracy

### 1.1 Early-retirement withdrawals — M, high value

**Now:** the paths charge no 10% additional tax on traditional or employer-plan withdrawals before 59½, and Roth
earnings drawn early are untaxed (review C1). The independence goal checks a "bridge" to 59½ but the results don't
reflect it.

**Add:**
- the 10% additional tax (IRC 72(t)) on traditional IRA and employer-plan withdrawals before 59½;
- the exceptions a plan can use: the Rule of 55 for the employer plan of a job left in or after the year of 55 (50
  for public safety), and death or disability;
- **Roth contribution basis** per Roth account (a role attribute, from the ledger's contributions where known), with
  contributions withdrawn first, tax- and penalty-free, and earnings taxed and penalized before 59½ (and before the
  account's five years);
- **72(t) substantially equal periodic payments** as an optional plan for an account: the amortization method's
  payment, fixed until the later of five years or 59½, with the penalty for breaking it;
- the **Roth conversion ladder**: conversions available penalty-free five years later, shown in the bridge check.

### 1.2 Tax gaps — M

**Now:** no capital losses, no AMT, no qualifying surviving spouse status, and a few MAGI definitions mixed up (review
C2, C5).

**Add:**
- capital losses: realized losses in taxable accounts, $3,000 a year against ordinary income, carried forward; and
  tax-loss harvesting as an option in the withdrawal strategy;
- the alternative minimum tax, for ISO exercises and large itemized SALT (a parameterized calculation from Form 6251,
  with rule data);
- qualifying surviving spouse for two years after a death with a dependent child (Pub. 501);
- the American Opportunity and Lifetime Learning credits for college goals (deferred decision OQ-TAX-1).

### 1.3 More states — L (one task each)

**Now:** South Carolina only (decision D4). The plan names NC, GA, FL, NY, VA and PA next.

**Add:** each state as rule data plus tests and a worked example, through the existing `parameterized.ts` where the
state fits it. A **move** in the plan (already in `FamilyPanel`'s Moves) then changes the state tax from that year.
Local income taxes (NY City, PA local) as a flat rate per move.

### 1.4 Annuities, further — M

**Now:** non-qualified deferred annuities, annuitizing from a deferred annuity or a traditional account, and
decisions between quotes (P17). Out: income riders, surrender charges, Roth-funded annuitizing (OQ-RET-7, OQ-RET-8).

**Add:**
- **guaranteed lifetime withdrawal benefits**: a benefit base, a roll-up rate and a withdrawal percentage by age, paid
  while the account lasts and then by the insurer; the rider fee on the benefit base. This is the commonest reason a
  retiree holds a variable annuity;
- **surrender schedule**: a charge by contract year, applied to withdrawals above the free amount, so the solver
  avoids them;
- annuitizing from a Roth account (payments tax-free), and a qualified longevity annuity contract (QLAC) inside an IRA,
  which is excluded from RMDs up to the limit.

### 1.5 Spending rules — M

**Now:** spending follows the budget and goals; withdrawals follow one of four orders (conventional, bracket fill,
proportional, custom).

**Add:** dynamic spending as a scenario option: **guardrails** (Guyton-Klinger: cut 10% when the withdrawal rate rises
20% above its start, raise when it falls), a **floor and ceiling**, or the **RMD method**. Results show the spending
path's range, not only the success rate, which is the question retirees ask ("how much might I have to cut?").

### 1.6 Long-term care — S to M

**Now:** long-term care appears only as a goal kind's assumption and in tips; as a random event it is out of scope
(ssmodel Q-IMP-8).

**Add:** a long-term care need as a goal or scenario event (a start age, a duration, a cost), with an insurance policy
as an account role (premiums, daily benefit, elimination period, inflation rider). Medicaid spend-down stays out.

### 1.7 Social Security, further — M

**Now:** worker, spousal and survivor benefits, the earnings test, claiming recommendations; divorced-spouse benefits
are out (OQ-RET-5); the joint claiming map (RPT-RET-2) is Later.

**Add:** the joint claiming map as a heat map of success or estate for every pair of claiming ages; divorced-spouse
and divorced-survivor benefits (a former spouse's PIA and the marriage length as inputs); the government pension
offset is gone since 2025, so nothing is needed there.

---

## 2. The ledger

### 2.1 Scheduled transactions — M, high value

**Now:** the budget has patterns (`src/engine/budget/patterns.ts`), but the register has no repeating transactions;
"Repeat the prior transaction" copies one by hand.

**Add:** a schedule on a transaction (monthly, every two weeks, yearly; an end date or a count), a **Due** list on the
register and Home ("3 due this week"), and **Enter** or **Skip** for each. Amounts may vary (enter the actual on the
day). The budget can offer its patterns as schedules.

### 2.2 Recurring-charge and unusual-transaction reports — S each

**Now:** both are "Later" (RPT-LED-20, RPT-LED-21).

**Add:** recurring charges detected from the vendor and the interval (subscriptions, with a changed amount flagged);
large or unusual transactions compared with the account's and the vendor's history. Both feed the review queue.

### 2.3 Statement reconciliation — M

**Now:** balance checks with a Confirm tick (OQ-LED-8 chose them over a reconciliation screen).

**Add:** a light reconciliation view: pick a statement's closing date and balance, see the transactions in that
period with a tick each, the difference left, and save the balance check when it reaches zero. It reuses the balance
check rather than adding a cleared flag (which P16 removed).

### 2.4 Investment holdings — L

**Now:** investment accounts are balances, with a revaluation transaction; holdings and lots are out (OQ-LED-5).

**Add, in steps:** first an **allocation** per account (stocks, bonds, cash shares), which the plan's return presets
could follow; later, holdings with quantities and prices entered or imported from OFX `INVPOS`, and cost basis per
lot for taxable accounts, which would make the plan's starting basis exact.

### 2.5 Import formats — S

**Now:** CSV with mappings and OFX/QFX.

**Add:** QIF (many banks and older Quicken exports still produce it), and saved CSV mappings matched to a file by its
header row automatically.

### 2.6 Attachments — M

**Now:** out (OQ-LED-9).

**Add:** receipts and statements stored in the `.plens` file (encrypted with it), attached to a transaction or a
balance check, with a size budget and a warning as the file grows. Useful at tax time; it makes the file larger, which
sharing through a sync folder tolerates.

---

## 3. Budget and goals

### 3.1 Budget history — S

**Now:** "Later" (RPT-BUD-11).

**Add:** budget and actual per category across years, as a chart and table, from closed budgets.

### 3.2 Goal conflicts with suggestions — M

**Now:** each goal shows what it would need (OQ-BLD-21); suggestions are later.

**Add:** when goals together don't fit, suggestions ranked by the smallest change: move a goal's date, lower its
amount, raise saving by an amount, or fund one goal before another by priority. Each suggestion is a what-if the user
can apply.

### 3.3 Money left in a 529 — S

**Now:** leftovers stay invested and are reported (OQ-BLD-6).

**Add:** the 529-to-Roth rollover (SECURE 2.0: up to $35,000 lifetime, the annual Roth limit, the account open 15
years), and changing the beneficiary to a sibling.

---

## 4. Files, sharing and safety

### 4.1 Plan history and selective restore — M, high value

**Now:** the ledger has an append-only log; the plan is one row replaced on each edit, so a plan mistake found later
can only be undone by restoring a whole-file backup (review D3).

**Add:** the last 50 plan versions kept in the file, a **Plan history** list (when, which scenario, what changed in
words), and **Restore this version** for the plan alone. For the ledger, **Restore from a backup…** could restore one
account's transactions, or show a backup read-only beside the open file.

### 4.2 Encryption hardening — S

**Now:** see review S1–S3, S5, S6.

**Add:** `secure_delete` (or a vacuum after re-encryption and password changes); a minimum password length and a
strength meter that suggests a passphrase; stronger scrypt parameters for new files; bounds on stored KDF
parameters; a help section on what encryption does and doesn't hide.

### 4.3 Backup retention by day — S

**Now:** the browser keeps the last 10 backups, which backing up on hide can cycle within a day (review D2).

**Add:** keep the newest five plus one per day for 14 days, as the backup folder already keeps one per day; show the
dates in File settings.

### 4.4 A read-only phone view — L

**Now:** desktop Chromium only (D5).

**Add:** a read-only, installable view for phones that opens a copy of the file (shared through the sync folder or
sent by the user): balances, budget status, recent transactions, and goals. No editing, so the single-writer rules
are untouched. The main cost is a second layout; OPFS and SQLite WASM already work in mobile Chromium and Safari.

---

## 5. Smaller conveniences

- **Calculator** (P20): insert the answer straight into the field that had focus before the calculator opened, and a
  short history of recent calculations in the session (S).
- **Command palette**: "Go to account …" and "New transaction in …" for every register (S).
- **Diagnostics**: record the errors now swallowed (review Q1) so **Copy diagnostics** includes them (S).
- **What-if comparison**: show two scenarios' year tables side by side with the differences highlighted (M).

---

## Suggested order

1. **1.1 Early-retirement withdrawals** and **4.2 encryption hardening**: they correct results and protect data.
2. **4.1 Plan history** and **4.3 backup retention**: cheap insurance against mistakes.
3. **2.1 Scheduled transactions** and **2.2 the two reports**: the most-used ledger gaps.
4. **1.2 Tax gaps**, **1.5 spending rules** and **1.3 more states**, as users need them.
5. The rest as their themes come up.
