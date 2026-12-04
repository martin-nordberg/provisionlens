# Results by phase: proposal

**Status: done** (P13.1–P13.5, 2026-12-04). The decisions are OQ-UI-16 in `docs/provisionlens-requirements.md` (with
FR-UI-21 and FR-BLD-5). Where the build differs from this proposal is listed under P13 in the implementation status
of `docs/provisionlens-plan.md`; the main one is that "Saved from pay" is **Your contributions** (it includes what the
surplus adds to retirement accounts, the HSA and goals).

## Issue

- **Building Years › Results and Retiring Years › Results are the same page.** Both show ssmodel's Results view: the
  whole timeline, the same columns, the same summary tiles. Only the tab and the address differ.
- **The page is about retirement.** It opens on a claiming date, its tiles are lifetime Social Security, taxes with
  IRMAA and when savings run out, and its tabs are the withdrawal schedule and claiming sensitivity. A household in
  its working years reads 30 columns of zeros (Social Security, RMDs, withdrawals, IRMAA, conversions) before it gets
  to anything about saving.
- **The working years' results are computed but not shown.** Each year row already carries the saving from pay, the
  employer's share, where the surplus went, limits used, debt and mortgage balances, goal reserves, children's
  accounts and what was drawn from savings (`YearRow` in `src/engine/sim/path.ts`). The Results page shows none of it.
  Some of it appears elsewhere (Saving and limits, Debt payoff, Goals), but only as charts or one topic at a time,
  never year by year in one table.

## Proposal

1. **Each Results page shows its own phase.** The phases are the Console's (`phaseRange` in
   `src/app/views/console/phase.ts`):
   - Building Years › Results: from the base year through the hand-off year (the first year without the earliest
     retiree's wages);
   - Retiring Years › Results: from the hand-off year to the end of the plan.

   The hand-off year shows in both, because part of it is worked and part is retired. It is marked in both tables
   (a divider line, or a "Retires" note in the Ages cell).
2. **A household with no working years** (nobody has pay or a business in the work model) has no Building Years
   results. Building Years › Results says so and links to Retiring Years › Results; Retiring Years › Results shows
   the whole timeline, as today.
3. **Each page has its own columns, tiles and tabs**, listed below. Columns whose values are zero in every row of the
   phase are hidden (for example Self-employment for a household without a business, or Inheritances when none falls
   in the phase). CSV export writes the columns shown.
4. **Building Years › Results drops the claiming date.** Claiming doesn't change the working years, except through the
   earnings test when someone claims while still working. The page uses the Console's recommended claim (the full
   retirement age claim until the recommendation is in), and says which claim it uses in its note. Retiring
   Years › Results keeps the claiming date selector.
5. **Building Years › Results groups its columns** (Income, Saving, Where the surplus went, Debt, Tax, Balances), with
   a "Columns" menu to hide a group. The table is wide; most people want saving and net worth, not every tax line.
6. **The detail strip and Explain** (click a cell for its breakdown, FR-UI-14) work on both pages as today. New
   columns that are sums of other values explain as those values.

## Columns

Legend: **✓** shown; **—** not shown; **if any** shown only when some row in the phase is not zero; **NEW** a column
that is not in today's Results table. The Source column says where the value comes from: an existing field of
`YearRow`, a value derived from fields, or an **engine change** (a new field the simulation must record).

### Columns today, by phase

| Group | Column | Building Years | Retiring Years | Notes |
|---|---|---|---|---|
| | Year | ✓ | ✓ | |
| | Ages | ✓ | ✓ | the hand-off year is marked |
| Income | SS Person 1, SS Person 2 | if any | ✓ | in working years only when claimed while working |
| | Earnings | ✓ (split, see NEW) | if any | Building shows wages and self-employment separately instead |
| | Other income | if any | ✓ | pensions, annuities |
| | Dividends + interest | ✓ | ✓ | |
| | Inheritances | if any | if any | |
| Spending | Expenses | ✓ | ✓ | |
| | of which housing | ✓ | ✓ | |
| | Healthcare | ✓ | ✓ | |
| | of which IRMAA | — | ✓ | Medicare starts at 65 |
| Withdrawals | RMDs | — | ✓ | |
| | Inherited IRA dist. | if any | if any | the 10-year rule can fall in working years |
| | From each account | — | ✓ | Building shows "Drawn from savings" instead |
| | Roth conversions | if any | if any | |
| Tax | AGI | ✓ | ✓ | |
| | Deduction, Itemized | ✓ | ✓ | |
| | Taxable income | ✓ | ✓ | |
| | Federal tax | ✓ | ✓ | |
| | State tax | ✓ | ✓ | |
| | Payroll tax | ✓ | if any | |
| Year-end balances | Each account | ✓ | ✓ | |
| | Total liquid | ✓ | ✓ | |
| | Home + real estate | ✓ | ✓ | |
| | Shortfall | — | ✓ | Building shows "Drawn from savings" instead |

Retiring Years › Results keeps every column it has today (with "if any" for the ones that are often zero) and adds
none. Its tabs (Year table, Withdrawal schedule, Sensitivity) and tiles stay as they are.

### New columns for Building Years

| Group | Column | Source | What it shows |
|---|---|---|---|
| Income | **NEW** Wages, Person 1 | engine change | each adult's wages (today only the household total is kept) |
| | **NEW** Wages, Person 2 | engine change | |
| | **NEW** Self-employment profit | engine change | net profit of the household's businesses (if any) |
| Saving | **NEW** Your contributions | `contributions` | what the household puts into retirement accounts, the HSA and goals, from pay and from the surplus (proposed as "Saved from pay") |
| | **NEW** Employer contributions | `employerContributions` | match and other employer money |
| | **NEW** Total saved | `saved` | everything saved: from pay, the employer's and the surplus |
| | **NEW** Savings rate | `saved / earnings` | the share of earnings saved that year (FR-BLD-5 shows it only as a first-year and an average tile) |
| | **NEW** Drawn from savings | `savingsDrawn` | what covered a shortfall while working; the row is flagged when above zero (FR-BLD-4) |
| Where the surplus went | **NEW** Emergency fund | `allocations` (`emergency-month` + `emergency-full`) | the surplus by waterfall step (FR-BLD-4, RPT-BLD-3 as numbers) |
| | **NEW** Extra debt payments | `allocations` (`high-rate-debt`) | |
| | **NEW** HSA | `allocations` (`hsa`) | |
| | **NEW** Retirement accounts | `allocations` (`match` + `retirement`) | |
| | **NEW** Goals and pledges | `allocations` (`pledges` + `must-have-goals` + `nice-to-have-goals`) | |
| | **NEW** Extra mortgage principal | `allocations` (`extra-mortgage`) | |
| | **NEW** Taxable investing | `allocations` (`taxable`) | |
| Debt | **NEW** Debt payments | `debtPayments` | payments on loans and cards (included in Expenses) |
| | **NEW** Debt owed | `debtBalance` | what's owed on loans and cards at year's end |
| | **NEW** Mortgage owed | `mortgageBalance` | what's owed on the mortgage at year's end |
| | **NEW** Interest paid | engine change | interest on the mortgage and debts that year: the cost of carrying debt |
| Goals | **NEW** Goal spending | `goals[].paid` (summed) | what was paid for goals that year (a car, tuition, a trip) |
| | **NEW** Goal reserves | `goals[].reserve` (summed) | money set aside toward goals at year's end |
| Tax | **NEW** Self-employment tax | engine change | Social Security and Medicare tax on self-employment (if any; today it's inside Payroll tax) |
| | **NEW** Tax saved by pre-tax saving | engine change | how much lower the year's tax was because of traditional contributions |
| Year-end balances | **NEW** Children's accounts | `childAccounts` | 529s and custodial accounts: in net worth, not in liquid savings (if any) |
| | **NEW** Net worth | `netWorthOf(row)` | liquid + home equity + children's accounts − debts (the Console's net worth) |
| | **NEW** Retirement readiness | engine change, or derived from FR-GOAL-20 | investable assets as a share of what retirement needs (RPT-BLD-9 as a number) |

Of the 26 new columns, 19 read values the engine already records, and 7 need a new field (marked **engine change**).
All 26 are in the first release (decision 4).

### Summary tiles

| Building Years › Results | Retiring Years › Results |
|---|---|
| Savings rate, first year and working years (from `householdOutputs`) | Terminal wealth, after tax |
| Total saved over the working years, with the employer's share | Lifetime Social Security |
| Debt-free year | Lifetime taxes + IRMAA |
| Net worth at retirement (today's $) | Lowest liquid balance |
| Years that drew on savings (from `shortfallYears`), or "None" | Savings depleted |
| Goals paid in full on this path, of all goals | |

The Building Years tiles are the Console's working-years tiles (FR-BLD-5) plus total saved and goals, so the two pages
agree. Today's Retiring Years tiles cover the whole timeline. They would cover retirement only, except lifetime Social
Security, which is the same either way.

### Tabs

| Building Years › Results | Retiring Years › Results |
|---|---|
| **Year table** | **Year table** |
| **NEW** **Limits used**: each adult's deferral, IRA and HSA use against the limit, by year (`limits`; RPT-BLD-8 year by year) | Withdrawal schedule |
| | Sensitivity |

## Decisions

Answered 2026-12-04 (OQ-UI-16):

1. **The hand-off year shows in both tables**, marked in each.
2. **All-zero columns are hidden automatically.** The Columns menu hides whole groups, and lists a column hidden for
   being zero as "(none in these years)".
3. **Building Years › Results uses the Console's recommended claim** (the full retirement age claim until the
   recommendation is in), and its note says which.
4. **All 26 new columns ship together**, the 7 engine changes included.
5. **No whole-life Results.** Goals › Whole life covers the whole timeline, and both phase tables can be exported.

## Tasks

- **P13.1 Phase filter.** Results takes a phase. Rows are cropped with `phaseRange`, the hand-off year is marked, and
  the no-working-years message and fallback are added. Building Years › Results drops the claiming date.
- **P13.2 Building Years columns from existing fields.** The 19 new columns that read from `YearRow`. All-zero
  columns are hidden, and there's a Columns menu by group. CSV export writes the columns shown.
- **P13.3 Building Years tiles and the Limits used tab.**
- **P13.4 Engine fields.** Wages per adult, self-employment profit, self-employment tax, interest paid, tax saved by
  pre-tax saving, retirement readiness. Each has unit tests, and Explain breakdowns where the column has parts.
- **P13.5 Specs, help and plan.** FR-OUT-4 and FR-BLD-5 updated, the help pages for both Results pages, and tooltips
  for every new column.
