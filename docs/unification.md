# Unification: one set of concepts from ledger to plan

**Status: decided, 2026-12-09; planned as P15.** Q1–Q17 (answered 2026-12-08) and Q18–Q25, which arose while
planning the work (answered 2026-12-09), are answered inline. The decisions are summarized under "Decisions" and
recorded as OQ-ROLE-11 in `docs/provisionlens-requirements.md`. The design is under "How it's built" and the tasks
are P15 in `docs/provisionlens-plan.md`.

# Issue

ProvisionLens was amalgamated from Checquery and ssmodel. There are still areas where there is redundancy
from that history:
- Checquery Accounts are partly redundant with ssmodel Investment Accounts. The intention was to tie these together by account role.
- The new budget functionality is partly redundant with Expenses in retirement planning; this is partially/optionally handled.
- Goals feel a lot like the nondiscretionary expenses for retirement planning.
- More specifically, retirement modeling has annuities which ought to be better linked (via account roles) to ledger accounts.

The user experience would be cleaner if there were less of a context switch from ledger, budgeting, and goals over to
retirement modeling.

# Task

Propose some options for improving the consistency of concepts across ProvisionLens.

---

# Decisions

From the answers to Q1–Q17 (2026-12-08):

- **The principles stand (Q1),** with two refinements:
  - **Migrations may assume the ledger is in place.** There is one `.plens` file in use, and it has its ledger. A
    plan-only household, with no ledger, doesn't need a migration path.
  - **New households work in order: ledger, then budget, then goals, then retirement.** The app encourages that
    order and doesn't offer shortcuts around it. A plan page whose facts are missing points to the page that holds
    them (the account editor, Paychecks, next year's budget) rather than offering its own inputs. The only entered
    values in the plan are assumptions and per-scenario overrides (P2 and P4 become one mechanism: an override).
- **U1 debts and the mortgage** from loan accounts, as proposed. A card is a plan debt only with a rate and payment
  (Q2); a variable rate is one rate plus dated refinances (Q3).
- **U2 the home** from its account, as proposed, **and other real estate is modeled** (Q4). Vehicles stay out of the
  plan (Q5).
- **U3 pay and saving** from paycheck templates, as proposed; the template is today's pay and Work's dated changes are
  the future (Q6). **Work and Projected earnings merge** into one page (Q7).
- **U4 pensions and annuities** from income accounts, as proposed (Q8). **Pension decisions** (lump sum or annuity,
  single or joint and survivor) are added to planning as a later task (Q9).
- **U5 one spending model,** as proposed (Q10). Retirement spending is this year's budget carried forward with dated
  changes, in today's dollars and indexed by each group's indexing (Q11).
- **U6 goals for finite or targeted things,** as proposed; goal spending is offered to the budget (Q12), and goals may
  repeat for life (Q13).
- **U7 vocabulary** and **U8 the "from the ledger" field,** as proposed (Q14).
- **U9 Setup,** as proposed; the ledger's fact pages stay in Setup (Q15).
- **From planning (Q18–Q25, 2026-12-09),** all as proposed, with one addition to Q22:
  - paycheck templates gain a pay frequency, defaulting from the budget's wage line (Q18);
  - after the first death, needs and wants scale by the survivor fraction; housing, debt interest and giving don't;
    healthcare is per person already (Q19);
  - a scenario with entered expenses keeps each planning group's entered total as an override, with its differences
    from the budget listed for review (Q20);
  - other real estate is modeled without depreciation; depreciation and recapture wait until after the first release
    (Q21);
  - contributions from the paycheck are kept as a share of gross, so they grow with pay, **capped at the IRS limits**
    (elective deferral, catch-up, IRA and HSA limits from rule data, FR-BLD-2), unless the scenario overrides them
    with a fixed amount (Q22);
  - pension decisions compare options on the Retiring Years Console, with a lump sum rolled into a traditional IRA
    (Q23);
  - the stored `PlanDocument` and the engine's `EngineHousehold` split, with `assemblePlan` between them (Q24);
  - the YAML reader stays for tests and dev scripts; fixtures that only test old schema versions go with the
    migrations (Q25).
- **Order** as suggested (Q16), in **one phase, P15** (Q17). Tasks that migrate the plan end with a **pause**: the
  owner opens the real file, checks the migration notes and results, and resolves the overrides before the next
  task. A final task removes the migration code once the file is fully migrated.

---

# Where things stand

The requirements already promise one account concept: "Nothing in the budget or the plan keeps a separate list of
accounts" (Section 5.2). FR-ROLE-5 goes further: loan roles carry rate, payment and term; home roles carry the home
model; employer plan roles carry contributions and match. The build delivered this for investment accounts only.
Everything else is still entered twice, once as a ledger fact and once as a plan input.

| Concept | Ledger and budget side | Plan side (Setup) | Linked today? |
|---|---|---|---|
| Investment and cash accounts | accounts with roles; balances | Investment accounts: return, fee, balance override, planned accounts | **Yes.** Derived by role (`engine/model/fromLedger.ts`); the scenario keeps only assumptions and overrides |
| Loans | liability accounts with rate, payment, term and start date as role attributes; the budget's loan-payment pattern already uses them | Debts: label, kind, balance, as-of, rate, payment, typed again (`Debt.ledgerAcctId` exists but nothing fills or reads it) | No |
| Mortgage | a `mortgage` liability account linked to its home | Home › Mortgage: balance, as-of, rate, payment, typed again | No |
| Home | a `primary-home` asset account, its value kept up to date with Revalue, and its cost basis | Home: value, basis, appreciation, costs, sale plan | No |
| Housing costs | budget lines on property-tax, insurance, upkeep and HOA roles | Home › costs | Partly: with a home, the budget's housing lines are left out and the home model's costs are used |
| Pay | wage accounts with a paycheck template (gross, withholding, deductions) | Work: salary, growth, changes, bonuses | No |
| Saving from pay | paycheck deductions to retirement accounts; employer-contribution income | Work › contributions: percent or amount, Roth share, match tiers | No |
| Pensions and annuities | `pension` and `annuity` income roles (owner only) | Income › annuities: monthly amount, start, COLA, survivor %, taxable share | No |
| Other income | income roles: rental (other taxable), gifts, and so on | Income › streams | No |
| Spending | the budget: lines by account, rolled up by planning group | Expenses: needs and wants, entered per scenario, **or** taken from the budget (`expensesFrom: 'budget'`, FR-BUD-23) | Optional, and either-or |
| One-time and periodic costs | budget lines (one-time, every N years), earmarks (sinking funds) | goals (amount, date, repeat, priority, must/nice, funding accounts) **and** one-time expense items | Overlapping, with a converter (`engine/goals/convert.ts`) |
| Saving toward goals | budget lines to asset accounts | goal contributions | No: FR-BUD-24 (budget saving lines become goal contributions) isn't built |
| Healthcare | budget lines on premium and out-of-pocket roles | Health care: COBRA, ACA, Medicare, out of pocket | Budget lines are left out in favor of the plan's model |
| Personal property tax | budget lines on the `personal-property-tax` role, linked to a vehicle | Setup's own list | Budget lines are left out in favor of the list |
| Social Security | `social-security-benefits` income, per person | Social Security: status, estimate, claim | No, but the plan's model is legitimately richer |
| Inheritances | `inheritance-received` income | Inheritances: expected, uncertain, future | No, but these are future events, not facts |

Two patterns cause most of the friction:

1. **The same fact typed twice.** A mortgage's rate is a role attribute *and* a Home field. When they disagree,
   nothing says so.
2. **Two vocabularies for one idea.** Needs and wants are "Nondiscretionary" and "Discretionary" in Expenses,
   "must-have" and "nice-to-have" in goals, `need` and `want` in the goal schema, and planning groups "essential" and
   "discretionary" in roles. The investment accounts page is "Investment accounts" in Setup and "Accounts and
   categories" in the ledger.

# Principles

These guide every proposal below.

- **P1. Facts live in the ledger; assumptions and the future live in scenarios.** This is OQ-ROLE-7's rule, applied
  everywhere, not just to accounts. A balance, rate, payment, paycheck or pension amount is a fact. A return,
  appreciation, raise, refinance or retirement date is an assumption about the future.
- **P2. Derived when the ledger has it, entered when it doesn't.** A plan-only household (no ledger yet, or the
  owner's converted YAML plan) must still work. A field shows where its value comes from, and an entered value
  overrides the ledger only when the user chooses that, per scenario. This generalizes `balanceFrom: 'entered' |
  'ledger'`.
- **P3. One number, one place.** If a value is in the ledger, Setup shows it read-only with a link to edit it there,
  never as a second input that can drift.
- **P4. Scenarios change assumptions, not facts.** A what-if ("refinance in 2028", "retire at 60", "spend 10% less")
  is a scenario change. The ledger's facts are the same in every scenario. Overriding a fact per scenario stays
  possible (P2), but it is visibly an override.
- **P5. Results don't move by surprise.** Each migration keeps every existing plan's results unchanged, or shows the
  difference and asks (NFR-TEST-8). The sample households' goldens change only where a ledger fact was ignored before.

**Q1.** Do you agree with these principles, especially P2 (keep entered values for plan-only households) and P4 (a
fact can still be overridden per scenario, visibly)? The alternative to P4 is stricter: facts can't be overridden
in a scenario at all, only changed in the ledger.

Answer: Agree, but any schema conversion can assume the plens file has ledger in place (there is only one plens 
file is use so far). Also I would like new ProvisionLens users to be encouraged to work in progression from ledger to 
budget to goals to retirement, not skipping steps.

---

# Proposals

Each proposal is independent and can be decided on its own. They're ordered by how much double entry they remove
and how settled the design is. Rough size: **S** (a few days), **M** (a week), **L** (more).

## U1. Debts and the mortgage come from liability accounts (M)

**Today:** Setup › Debts and Home › Mortgage repeat what loan accounts already hold (balance, rate, payment, term).
The budget's loan-payment lines already amortize from the ledger's figures (`engine/budget/loanPayment.ts`), so year 1
of the plan and the debt model can disagree.

**Proposal:**
- Every account in a loan role (mortgage, home equity, student loans, auto, card, personal, other) is a plan debt,
  just as investment accounts are plan accounts today. Its balance is the ledger balance the day before the base
  date; rate, payment, term and kind are its role attributes.
- The mortgage stops being part of Home. It's one of the debts, marked by its role and linked to its home by the
  existing `securedBy` attribute. The engine's special mortgage handling (extra principal, payoff in a sale) keys off
  the role, not off `home.mortgage`.
- The scenario keeps only what's about the future, per debt: refinances, forgiveness, extra principal and lump sums,
  plus the payoff strategy.
- Setup › Debts becomes a list of the household's loan accounts with their facts shown read-only (each linked to
  its register and account editor), and the scenario columns editable. Planned debts (a future car loan or the house
  purchase's mortgage) stay as planned entries, as planned accounts do (FR-ROLE-11).
- A loan account missing its rate or payment is flagged in the role map (it already is) and on the Debts page,
  instead of silently modeling a zero rate.

**Migration:** each existing plan debt is matched to a loan account by `ledgerAcctId`, then by kind and balance.
Matched entries keep their differing values as scenario overrides (P2), so results don't change. Unmatched ones stay
as planned debts.

**Q2.** Should a credit card that's paid in full each month be a plan debt? Proposal: only when its role attributes
give a rate and a payment. Otherwise it's ignored, as now, since its balance is spending already in the budget.

Answer: As proposed

**Q3.** Variable-rate loans: the role has a fixed/variable choice but the plan has one rate. Keep one rate and treat
changes as dated refinances in the scenario (proposal), or add a rate path?

Answer: as proposed

## U2. The home comes from its account (S)

**Today:** Home asks for the value and basis that the `primary-home` account already has (kept current with
Revalue).

**Proposal:**
- The home's value is the `primary-home` account's balance; its basis is the account's cost-basis attribute.
- Appreciation, the sale plan and replacement-cost cuts stay in the scenario, as assumptions.
- Home costs (property tax, insurance, upkeep, HOA) come from the budget's lines on those roles when expenses come
  from the budget, growing with inflation (as the engine's home costs always have; P15.4 first said the home's value). Without a budget they're entered, as now. This removes today's
  either-or rule in `toPlan.ts`, where a home in the scenario silently drops the budget's housing lines.
- Other real estate accounts (a cabin, a rental) appear in the plan the same way, as illiquid assets that appreciate
  and can have a sale plan. Today the engine ignores them, so they're missing from projected net worth.

**Q4.** Should other real estate be modeled (value, appreciation, carrying costs, rental income from its income
account, an optional sale), or stay out of the plan as now? It's real work in the engine: inherited real estate
already has most of the model (`InheritedRealEstate`).

Answer: Add other real estate

**Q5.** Vehicles are revaluable assets too. Keep them out of the plan (proposal: they're consumption, and the vehicle
goal handles replacements), or show them in projected net worth with a depreciation rate?

Answer: as proposed

## U3. Pay and saving come from paycheck templates (M)

**Today:** a wage account's paycheck template has gross pay, withholding and every deduction, including 401(k),
HSA and the employer match. Setup › Work asks for salary and contributions again, as a percent with match tiers.

**Proposal:**
- **Salary** defaults to the template's gross pay times its paychecks per year. Work keeps growth, dated changes,
  bonuses and the retirement date: the future.
- **Contributions** default from the template's lines to retirement and HSA accounts: the amount per paycheck, or
  the percent of gross when that's what the paycheck shows. The Roth share comes from which account (traditional or
  Roth role) each line goes to.
- **Match** can't be read reliably from a paycheck (the formula isn't on the stub), so it stays entered in Work. It
  is checked against the template's employer-contribution line, with a note when they differ.
- A household without paycheck templates enters salary and contributions as now (P2).

**Q6.** When pay changes (a raise), the user would update the paycheck template, and the plan follows. Is that the
right place, or should a raise be entered in Work as a dated change, leaving the template as "pay as of today"?
Proposal: the template is today's pay; Work's dated changes are the future. A raise that has happened is a template
edit.

Answer: as proposed

**Q7.** Should Work and Projected earnings merge? Projected earnings is ssmodel's per-year table, and it's replaced
by Work whenever pay is entered. One page, "Work and pay", with the table as an advanced view, would remove a
concept.

Answer: yes, merged

## U4. Pensions, annuities and other income come from income accounts (M)

**Today:** an annuity in the plan has a monthly amount, start date, COLA, survivor percentage and taxable share.
The `pension` and `annuity` income roles have only an owner, and nothing links the two. Income streams (rent from a
rental, part-time pay in retirement) are separate again.

**Proposal:**
- Give the `pension` and `annuity` roles the attributes the engine needs: monthly amount, start date, COLA, survivor
  percentage, and taxable share or exclusion ratio with basis. These are facts from the pension statement or
  annuity contract.
- Each income account in those roles is a plan annuity, as investment accounts are plan accounts. The plan's
  annuity list becomes those accounts plus planned ones (a pension that starts in 2035 has no account yet, so it's
  planned, as in FR-ROLE-11).
- Once payments start, the ledger's actual income on the account confirms or corrects the amount: the Income page
  shows "Received $X last year; the plan expects $Y."
- Income streams link to income accounts by role the same way (other taxable income, self-employment in retirement).
  A stream that's only a plan idea ("consulting after I retire") stays a planned stream.

**Q8.** Should the attributes live on the income account (proposal, P1: they're facts) or on the asset account
for an annuity bought with a lump sum? A purchased annuity is an asset with a cash value in some contracts, and an
income stream in all of them. Proposal: the income account carries the payout facts; a cash value, if any, is an
`other-asset` account, not modeled.

Answer: as proposed

**Q9.** A pension with a choice still to make (lump sum or annuity, single or joint and survivor) isn't modeled
today. Out of scope for this work (proposal), or worth a goal-like "decision" in the plan?

Answer: Add pension decision making to planning as a later task in the plan

## U5. One spending model: the budget, carried forward (L)

**Today:** Setup › Expenses has two modes. "Entered" uses its own lists of needs and wants. "From the budget" uses the
budget for years 1 and 2 and indexes planning groups after that, while the entered lists sit unused. The scenario
switches between them, so a household can have a budget and still plan with stale entered expenses.

**Proposal:**
- **Spending in the plan is the budget's planning groups, carried forward.** Year 1 and year 2 come from the budget
  (as FR-BUD-23 does now). After that, each planning group grows by its indexing.
- **Life changes are dated changes to a group, not separate lines.** "Childcare ends in 2031", "discretionary −20% at
  75", "essentials +$6,000 when we retire": these are the scenario's spending changes, each tied to a planning group
  (or one budget account). They replace today's entered expense items, which are free-floating labels with no tie to
  the budget.
- **Without a budget**, the household enters annual amounts per planning group: the same model with the budget's
  figures typed in. Onboarding's quick setup does this. *(Superseded by Q1's answer: without a budget, Spending
  points to Next Year's budget instead. Onboarding and the samples already build a budget and take spending from it.)*
- **What-if levers stay:** the needs and wants scales apply to the groups (essentials are needs, discretionary is
  wants; see U7 for the vocabulary).
- Taxes, healthcare and personal property tax stay modeled by the plan, and the budget lines in those groups stay
  excluded, as now. The Expenses page says so beside each excluded group, as it does today in the budget panel.

**Migration:** each entered expense item becomes a spending change on its nearest planning group (by its ledger
account's role if it has `ledgerAcctId`, otherwise by its label and needs/wants list), with the same amount, dates
and indexing. One-time items become goals (U6). Results stay the same (P5), and the converted list is shown once
for review.

**Q10.** This is the largest change. Is it the right direction, or should the plan keep free-form expense lines
alongside the budget? The trade-off: free-form lines are easy to understand on their own; group changes keep the
plan and the budget the same numbers.

Answer: as proposed

**Q11.** Should the base for retirement spending be this year's budget, with explicit changes at retirement (as
proposed), or a separate "retirement budget" draft? Proposal: changes, since a second budget is a lot to maintain.
Retirement-specific costs (Medicare, travel) are already modeled or are goals.

Answer: as proposed, accounting for inflation as appropriate

## U6. Goals are for finite, dated things; spending is for ongoing costs (M)

**Today:** goals and expense items overlap. A goal can repeat ("every 5 years") or run yearly to an end date, which
is what an expense item does. A one-time expense item is what a goal does, and `convert.ts` turns one into the other.
"Must-have" goals feel like nondiscretionary expenses because, in the engine, they're paid the same way in
retirement.

**Proposal: one dividing line.**
- **Spending** (U5) is the ongoing cost of living: anything the household pays every year with no end planned, by
  planning group.
- **A goal** is anything with a target: a date, an amount, or a reason to save ahead. That includes repeating goals
  (a car every 8 years, a trip every 5) and goals that end (college, childcare as a new-child goal, a travel phase).
- One-time expense items go away; they're always goals. The "Convert to goals" offer becomes an automatic migration
  (U5).
- **Budget lines feed goals.** Build FR-BUD-24: a budget line to a goal's funding account is that goal's year-1
  contribution, and an earmark (sinking fund) on an expense account can be linked to a goal, so the repair reserve
  goal and the budget's "home repairs" earmark are the same money.
- **The Goals page shows the ledger:** each goal's funding accounts with their current balances (already), and its
  progress from actual saving this year, not only the plan.

**Q12.** Should a goal's spending also appear in the budget? Example: the "new car in 2029" goal pays $30,000 in
2029. When 2029's budget is started, should it get a line for it automatically (proposal: offer it, as a one-time
line linked to the goal), or leave the budget alone?

Answer: as proposed

**Q13.** Repeating goals that never end ("a trip every 2 years for life") are really spending. Allow them as goals
(proposal: yes, because the funding, priority and must/nice handling are worth having), or require an end?

Answer: as proposed

## U7. One vocabulary (S)

**Proposal:** pick one word for each idea and use it in Setup, Goals, the budget, help and reports.

| Idea | Today | Proposed |
|---|---|---|
| Spending you can't cut | essential (planning group), nondiscretionary (Expenses), need (goal schema), must-have (goals) | **Needs** for spending; **must-have** for goals |
| Spending you can cut | discretionary (planning group and Expenses), want, nice-to-have | **Wants** for spending; **nice-to-have** for goals |
| The plan's view of an account | Investment accounts (Setup) | **Accounts in the plan**: the ledger's accounts with their assumptions |
| The plan's spending | Expenses (Setup), spending (budget, reports) | **Spending** |
| The plan's income other than pay and Social Security | Income (Setup), with "annuities" and "streams" | **Other income**, with **pensions and annuities** and **other income** |
| A scenario's change to a fact | override, entered, balanceFrom | **Override**, shown as "Overridden in this scenario" with a reset |

**Q14.** Needs and wants for spending but must-have and nice-to-have for goals: is that two vocabularies for the same
idea (and should goals say needs and wants too), or a real difference? Proposal: keep both. A goal's must-have counts
toward the plan's success; a want in spending is what the "wants" lever scales. They behave differently, so
different words help.

Answer: as proposed

## U8. "From the ledger" shown the same way everywhere (S, with each of U1–U4)

**Proposal:** one small component for every plan field whose value can come from the ledger:
- the value, with "from *account name*, as of *date*" and a link to its register or account editor;
- an **Override in this scenario** action that turns it into an input, with **Use the ledger's** to undo;
- a warning when the ledger lacks the fact (a loan without a rate), linking to the account editor.

Investment accounts already work this way in substance (`balanceFrom`), but not in look. Debts, the home, pay,
contributions and pensions would share the component.

## U9. Setup follows the unification (S, after the others)

**Proposal:** once U1–U5 land, Setup's list shrinks and reads as "facts, then assumptions":
- **Household:** Family, Accounts and categories, Role map, Vendors, Paychecks (the facts).
- **Building Years:** Work and pay (U3, U7), Saving (the waterfall and goals' order), Debts (U1: assumptions only).
- **Retiring Years:** Social Security, Accounts in the plan (U7), Other income (U4), Inheritances, Spending (U5),
  Health care, Assumptions, Strategy.
- Home's facts move to its account; Home in Setup keeps appreciation and the sale plan, and could fold into Accounts
  in the plan as the home's row.

**Q15.** Should the ledger's fact pages (Accounts and categories, Paychecks) stay in Setup, or move to Past, which is
where the ledger lives? Proposal: stay in Setup. They're set up once and rarely changed, and Setup's red marks guide
a new household through them.

Answer: as proposed

---

# Options considered and not proposed

- **Make the plan's own lists the source of truth and drop roles from the engines.** It's simpler for plan-only users
  but contradicts D9 (one account concept) and loses the ledger's actuals.
- **Derive everything, with no entered values.** Cleaner, but it breaks plan-only households and the converted ssmodel
  plan (P2), and makes the app unusable until the ledger is complete.
- **A separate retirement budget.** Covered in Q11.

# Suggested order

1. **U7** (vocabulary) and **U8** (the shared "from the ledger" component): small, and every later step uses them.
2. **U1** (debts and mortgage): the most double entry, and the budget already reads the same attributes.
3. **U2** (home), then **U4** (pensions and annuities).
4. **U3** (pay and saving): depends on paycheck templates being filled in, so it needs good fallbacks.
5. **U6** (goals and spending, FR-BUD-24), then **U5** (one spending model): the largest change, best done last,
   when the rest is linked.
6. **U9** (Setup's list) at the end.

Each step migrates files with results unchanged (P5), adds tests that the derived plan equals the entered one for
the sample households, and updates help and the requirements.

**Q16.** Is this order right? An alternative is U5 and U6 first, since needs, wants and goals are what you noticed
most; they're also the riskiest.

Answer: suggested order is good

**Q17.** Should this be one plan phase (P15, about six tasks) or split into two: P15 for facts from the ledger
(U1–U4, U7, U8), P16 for spending and goals (U5, U6, U9)?

Answer: one phase is fine, but make clear if work needs to pause between tasks to migrate the one existing plens 
file successfully. Also there will come a point where that one plens file is fully migrated and the migration
code can be abandoned, probably a final task.

---

# How it's built

This section is the design the P15 tasks share. The tasks themselves are in `docs/provisionlens-plan.md`.

## Facts, assumptions and overrides in the schema

One pattern for every plan entity that has a ledger account behind it (accounts, debts, the home and other real
estate, pensions and annuities, wages and contributions):

- **A linked entry** has `ledgerAcctId`, the scenario's assumptions about the future (return, refinances, sale plan,
  COLA view, and so on) and an optional **`override`** object holding any facts the scenario replaces (balance,
  rate, payment, monthly amount, salary). Nothing else is stored: the facts come from the ledger when the plan runs.
- **A planned entry** has no `ledgerAcctId` and holds its facts itself, as planned accounts do today (FR-ROLE-11).
  When the real account is opened, linking it turns the facts into an override that the user can then clear.
- **Every ledger account in a modeled role joins the plan** with default assumptions unless the scenario says
  otherwise, exactly as `scenarioAccountsFromLedger` does for investment accounts today. A scenario can leave one
  out with `included: false`.
- **`balanceFrom: 'entered'`** on accounts becomes `override.balance`, so accounts follow the same pattern.

The engine never sees the difference. A pure "assemble" step (today's `planWithLedger` and `planWithBudget`, grown
into one `assemblePlan(doc, facts)` in `src/engine/model/`) builds the full engine inputs from the scenario
and the ledger: facts from accounts, overridden where the scenario says so. The engine's input stays today's shape
(see the next section), which keeps the engine and its goldens stable while the stored schema changes around them.

## Two shapes: the stored plan and the engine's input

Today one schema, `HouseholdFile`, is both what the file stores and what the engine reads, and the YAML fixtures
behind ssmodel's goldens and the engine tests are written in it, with no ledger. After P15 the stored plan holds only
links, assumptions and overrides, which the engine can't run without a ledger. So the two split:

- **`EngineHousehold`**: today's `HouseholdFile` shape, frozen as the engine's input (accounts with balances, debts
  with rates, annuities with amounts, expense items). The engine, the reference engine, the YAML reader and every
  engine fixture use it, so none of them change and the goldens stay put.
- **`PlanDocument`**: what the `.plens` file stores, with the schema version and migrations. It changes task by task.
- **`assemblePlan(doc, facts): EngineHousehold`** is the only bridge. Spending by planning group with dated changes
  (U5) assembles into expense items, as `toPlan.ts` already does for the budget.

Each task moves one part of `PlanDocument` away from the engine shape and extends `assemblePlan` to fill it back in.
Until a part moves, the two are identical and `assemblePlan` copies it. **Q24** below asks to confirm this split.

## Ledger facts

`LedgerSnapshot` grows into **`LedgerFacts`**: accounts with their names, roles and attributes (including paycheck
templates), balances the day before the base date, last year's actual totals per income and expense account (for
"received $X; the plan expects $Y"), and the budgets for years 1 and 2. The app builds it from the store (as
`src/state/scenario.ts` and `src/state/budgetLink.ts` do now, merged), and tests build it from fixtures.

## Migrations that need the ledger

Migrations so far take only the plan's JSON (`src/schema/migrations.ts`). Matching a plan debt to a loan account
needs the ledger, so plan migrations gain an optional context: `migrate(raw, fromVersion, notes, facts?)`.

- **Where they run:** in the store worker's `planGet`, which has the open file. It builds `LedgerFacts` from the
  materialized store before migrating. Per Q1, the ledger is always there; without one the migration stops with a
  clear error rather than guessing.
- **What they do:** each one links what it can and keeps every value that differs from the ledger as an override,
  so **results are unchanged** (P5). Anything it can't place stays as a planned entry, with a note.
- **What the user sees:** the existing migration notes (`documentStore.notes`) list what was linked, what became an
  override, and what stayed planned. Setup marks each override, and **Use the ledger's** resolves it.
- **Writing facts to the ledger:** a migration never changes the ledger. Where the plan holds a fact the ledger lacks
  (a pension's monthly amount, a loan's rate), the "from the ledger" field offers **Save to the account**, which
  writes the role attribute through the normal, undoable ledger command and clears the override.
- **The pause:** after each migrating task ships, the owner opens the real file, checks that the Console's
  recommendation and the Results are the same as before (an e2e test does this for the samples), reads the notes,
  and saves or clears the overrides. The next migrating task waits until then, so each migration starts from a file
  that the previous one fully settled.
- **Retiring the code:** P15.13 removes every plan migration (the old v1–v4 ones too), the ledger-aware context and
  the legacy fields, once the owner's file is at the final schema version. Older files are then refused with a
  message, as newer ones are today.

## Checking results don't move

- **Samples:** each migrating task runs the eight sample households through the migration and asserts identical
  deterministic results and Monte Carlo goldens (NFR-TEST-12). Where a sample's ledger and plan disagreed on a fact,
  the sample generator is fixed to agree, so the goldens stay put; any golden change is explained in the commit.
- **A before-and-after check:** a dev script, `scripts/planCheck.ts`, opens a `.plens` file (password from the
  prompt), migrates it in memory and prints the deterministic year table and recommendation before and after. The
  owner runs it on the real file at each pause, without writing anything.

---

# Questions from planning

Answered 2026-12-09; summarized under "Decisions".

**Q18.** Paycheck templates have gross pay per paycheck but no pay frequency, so U3 can't turn them into a salary.
Add a frequency to the template (weekly, biweekly, twice a month, monthly), defaulting from the budget's wage line
pattern when there is one (proposal), or read it only from the budget?

Answer: as proposed

**Q19.** Survivor scaling: today each expense item is marked per-person (scaled by the survivor fraction after the
first death) or not. With spending by planning group (U5), which groups scale? Proposal: essentials and wants scale;
housing, debt interest and giving don't; healthcare is modeled per person already.

Answer: as proposed

**Q20.** A scenario that uses entered expenses today (the owner's converted plan may) would get the budget as its
base under U5, which changes results. Proposal: the migration keeps each group's entered annual total as an override
("set essentials to $X"), so results don't move, and lists the differences from the budget for the owner to resolve
one by one.

Answer: as proposed

**Q21.** Other real estate (U2): a rental's depreciation and its recapture on sale are real tax effects but a lot of
rule work. Proposal: model the value, appreciation, carrying costs, rental income (taxed as ordinary income, with no
depreciation deduction) and the sale's capital gain; depreciation and recapture go on the "after the first release"
list.

Answer: as proposed

**Q22.** Contributions from the paycheck (U3) are dollars per paycheck. As pay grows, should a contribution stay a
fixed dollar amount or grow as a percent of pay? Proposal: the share of gross on today's paycheck, kept as a percent,
so it grows with pay, unless the scenario overrides it with a fixed amount.

Answer: as proposed, but limited to max allowed by IRS

**Q23.** Pension decisions (Q9): proposal for the later task (P15.12): a pension account can have a pending choice
among options (a lump sum, single life, joint and survivor at a percentage), each with its amounts. The Retiring Years
Console compares them like claiming dates, with the lump sum rolled into a traditional IRA, and recommends one.

Answer: ok

**Q24.** The split into `EngineHousehold` (the engine's input, today's shape, used by YAML fixtures and engine tests)
and `PlanDocument` (what the file stores), with `assemblePlan` between them. The alternative, one schema with
optional facts everywhere, is less code but lets ledger facts leak back into the stored plan, which is what P15
removes. Proposal: split.

Answer: as proposed

**Q25.** When the migration code is removed (P15.13), should the household YAML reader go too? Tests and the sample
fixtures use YAML (`src/schema/yamlio.ts`), but the app no longer reads YAML. Proposal: keep the reader for tests and
dev scripts, drop the YAML fixtures that exist only to test old schema versions.

Answer: as proposed
