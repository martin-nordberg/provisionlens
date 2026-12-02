# Setup in one place: implementation plan

**Status: done** (P12.1–P12.6, 2026-12-02). See the P12 entry in `docs/provisionlens-plan.md`. This document stays as
the record of the decisions (OQ-UI-15) and the inventory.

## Issue

The Setup screens are confusing:

- They are spread over several screens in several tabs.
- The Setup tab looks and navigates differently from Building Years › Setup and Retiring Years › Setup.
- Building Years › Setup and Retiring Years › Setup are the same screen. Building Years only opens it on Work.
- Some screens save as you type. Others have a Save button that is easy to forget (Accounts and categories,
  Vendors).

## Resolution

- Everything moves under the one **Setup** tab.
- The Setup tab uses the left-navigation layout of today's Retiring Years › Setup, with a level of grouping. Items
  use sentence case, like the app's other pages (D3).

  | Group | Item | Comes from |
  |---|---|---|
  | Household | Family | Household panel, without the IRMAA lookback |
  | | Work | Work panel |
  | | Projected earnings | Earnings panel: the projected earnings grids only |
  | | Home | Home panel |
  | Accounting | Accounts and categories | Setup › Accounts and categories |
  | | Role map | Setup › Role map |
  | | Vendors | Setup › Vendors |
  | Building | Paychecks | Setup › Paychecks |
  | | Saving | Saving panel |
  | | Debts | Debts panel |
  | Retiring | Earnings history | Earnings panel: the earnings record and SSA statement fields, plus the IRMAA lookback from Household |
  | | Social Security | Social Security panel |
  | | Investment accounts | Accounts panel (the plan's accounts) |
  | | Inheritances | Inheritances panel |
  | | Income | Income panel |
  | | Expenses | Expenses panel |
  | | Health care | Healthcare panel |
  | | Assumptions | Assumptions panel |
  | | Strategy | Strategy panel |
  | File | File settings | Setup › File settings |

- Whenever the file has a plan, the scenario tabs show across the whole Setup tab (D1).
- Accounts and categories and Vendors lose their Save buttons. A change is saved when you leave the account or
  vendor, and a new **Reset** button puts back what's saved (D4, D5).

---

## Decisions

These were open questions. The user answered them on 2026-12-02.

- **D1 Scenario tabs.** The scenario tabs show on the Setup tab whenever the file has a plan.
  - These items are per scenario: Work, Home, Saving, Debts, Investment accounts, Inheritances, Income, Expenses,
    Health care, Assumptions, Strategy, and part of Social Security.
  - Plan-wide items carry the "shared" badge, as Household does today: Family, Projected earnings and Earnings
    history.
  - Accounting and File items carry no badge.
  - *Changed after P12 (user, 2026-12-02):* no badges in the list. Each plan item's title ends "(all scenarios)"
    (Family, Projected earnings, Earnings history, Social Security) or "(this scenario)" (the rest). On Social
    Security only the Trust fund heading says "(this scenario)", since each adult's benefit and claiming month are
    the household's.
  - FR-UI-25 adds Setup to the pages with scenario tabs.
- **D2 What `/setup` shows.** `/setup` opens the last Setup item visited, or Family when there is none. The
  Overview tiles go. `setup.md` becomes the help for the Setup tab as a whole.
- **D3 Names.** Items use sentence case: "Projected earnings", "Earnings history", "Health care". Retiring ›
  Accounts becomes **Investment accounts**, so it isn't confused with Accounting › Accounts and categories.
- **D4 Role changes.** A role change applies as soon as it's picked. If the change needs confirming (it has
  effects), the confirmation shows at that moment, as the Primary checkbox already saves at once. "Save when you
  leave" covers only the name, description, category and role attributes.
- **D5 Leaving with an empty name.** The other fields are saved, the old name is kept, and a short notice says
  so. Leaving is never blocked.
- **D6 Old routes.** `#/retiring/setup` and `#/building/setup` are removed with no redirects, since nobody has
  bookmarks to them.
- **D7 No extra Setup links.** The Building Years and Retiring Years Consoles get no Setup link beyond the "Go to
  Setup" button shown when the Console is incomplete. Their menus become:
  - Building Years: Console, Saving and limits, Debt payoff, Rent vs. buy, Earliest retirement, Results
  - Retiring Years: Console, Results, Compare
- **D8 Role map mark.** Role map shows the incomplete mark when roles have problems. The Home checklist and the
  dashboard already count those problems.

---

## Inventory: everything that moves

This is the checklist that keeps anything from being lost. Every row must be reachable after the reorg. Task P12.6
checks each row by hand and with the tests named below.

### Plan panels (today in `src/app/views/setup/panels/`, shown under Building Years › Setup and Retiring Years › Setup)

| Today | What it holds | Scope | New home |
|---|---|---|---|
| Household | Each adult (name, birth date, sex), base date, state of residence, Dependents, Moves | plan-wide | Household › Family |
| Household | IRMAA lookback (actual MAGI before the model starts) | plan-wide | Retiring › Earnings history |
| Work | Each adult's pay, real growth and retirement month; Changes to pay; Bonuses; Saving from pay; Business | scenario | Household › Work |
| Earnings | Earnings record per adult not yet claiming; SSA statement FRA estimate and statement date; PIA summary and statement check | plan-wide | Retiring › Earnings history |
| Earnings | Projected earnings per adult (wages, self-employment) | plan-wide | Household › Projected earnings |
| Social Security | Current benefit and start month, planned claiming month, Trust fund (benefit cut, steps) | mixed | Retiring › Social Security |
| Accounts | The plan's accounts, goals funded by them, Inherited IRAs | scenario | Retiring › Investment accounts |
| Saving | Where a surplus goes, where a shortfall comes from, emergency fund, retirement savings target | scenario | Building › Saving |
| Debts | Debts, payoff strategy, extra a month | scenario | Building › Debts |
| Home | Home owned, value, appreciation, Mortgage, Annual costs, Sale, Replacement home | scenario | Household › Home |
| Inheritances | Inheritances, inherited real estate (with its life-stage "Turn on" note) | scenario | Retiring › Inheritances |
| Income | Other income streams, Annuities | scenario | Retiring › Income |
| Expenses | Expenses from the budget switch, nondiscretionary and discretionary expenses, survivor fraction, bequest target | scenario | Retiring › Expenses |
| Healthcare | Before Medicare (coverage, premiums, COBRA), Medicare per person, medical inflation (with its life-stage note) | scenario | Retiring › Health care |
| Assumptions | Returns, Inflation, Longevity, Future federal tax, Simulation, Other | scenario | Retiring › Assumptions |
| Strategy | Withdrawal strategy, Recommendation, Roth conversions | scenario | Retiring › Strategy |

These also move with the panels:

- **"Needed for the Console"** (`completeness.ts`): the box at the foot of the left navigation and the incomplete
  marks on items. Its `section` targets change: `household` becomes Family, `earnings` becomes Earnings history,
  and `accounts` becomes Investment accounts.
- **Life-stage notes** (`lifeStageNote`, `LifeStage`): Health care and Inheritances.
- **The "shared" badge** marks the plan-wide items (D1); now "(all scenarios)" or "(this scenario)" in each plan item's
  title.
- **Scenario tabs** (`ScenarioTabs`): they move from the Building Years and Retiring Years Setup pages to the Setup
  tab (D1).
- **Right-click › Add to Console** on panel fields: it must keep working from the new pages
  (`console.e2e.ts` › "add a Setup field to the Console").
- **Undo and redo** (Ctrl+Z, Ctrl+Y): plan items use the plan's undo, and Accounting items use the ledger's undo.
  `useShortcuts.ts:16` picks the ledger by path. The paths for Accounts and categories and for Vendors stay the
  same, but this needs checking.

### Ledger and file pages (today under the Setup tab)

| Today | Route | New home | Notes |
|---|---|---|---|
| Overview (tiles) | `/setup` | removed (D2) | `/setup` opens the last item. `SectionLinks section="setup"` goes away |
| Accounts and categories | `/setup/accounts?type=&select=` | Accounting › Accounts and categories | Keep the `type` and `select` search parameters, which the role map and palette links use |
| Role map | `/setup/roles` | Accounting › Role map | Gains the incomplete mark (D8) |
| Paychecks | `/setup/paychecks` | Building › Paychecks | |
| Vendors | `/setup/vendors` | Accounting › Vendors | |
| File settings | `/setup/file` | File › File settings | File menu › File settings… goes here |

### Links and text that point at the old places

- **Links to change:**
  - `src/app/views/console/ConsoleView.tsx:42`: the "Go to Setup" button goes to the first incomplete item, or
    Family when nothing is incomplete.
  - `src/app/pages/home/Checklist.tsx:57`: the earnings record now links to Earnings history.
  - `src/app/pages/home/Checklist.tsx:66`: retirement dates now link to Work.
  - `src/app/pages/building/SavingReportsPage.tsx:64`: now links to Saving.
  - `src/app/shell/CommandPalette.tsx:150-160`: the "Retirement setup" group and `setSetupSection` go. Setup items
    come from `sections.ts` like every other page.
  - `src/app/sections.ts`: remove the Setup entries from Building Years and Retiring Years (D7), and list the Setup
    items.
  - `src/app/routes.tsx`: remove `buildingPage('setup')` and `retiringPage('setup')` with no redirects (D6), and add
    the Setup routes.
  - `BuildingView` and `RetiringView`: remove the `setup` case. `BuildingView`'s `setSection('work')` goes.
  - `src/state/uiStore.ts`: `setupSection` and `setSetupSection` become `lastSetupItem`, the route of the last item
    visited, which `/setup` opens (D2). The route itself says which item is open.
- **Text to change:**
  - `EstimatedTax.tsx:112`: "Retiring Years › Setup"
  - `DebtPayoffPage.tsx:20`: "Building Years › Setup › Debts"
  - `RetirementDatePage.tsx:77`: "Building Years › Setup › Work"
  - `GoalDetailPage.tsx:1079`: "Retiring Years › Setup › Assumptions"
  - `GoalDetailPage.tsx:1139`: "Retiring Years › Setup › Home"
  - `GoalDetailPage.tsx:1452`: "Building Years › Setup › Debts"
  - `src/help/concepts/waterfall.md:16`: "Building Years › Setup › Saving"
  - Any text naming the plan's "Accounts" panel or "Healthcare" changes to "Investment accounts" and "Health care"
    (D3). Find them with a search during P12.2.
- **Text that stays correct** ("Setup › …" still names the right place):
  - `PastPage.tsx:35`, `TransactionEditor.tsx:121`, `StartBudget.tsx:78`, `PaychecksPage.tsx:44`,
    `DebtReports.tsx:127`, `engine/budget/start.ts:212`, `schema/model.ts:722`, `how-to/backup.md`,
    `how-to/paycheck.md`
  - The `// Setup › …` comments at the top of each page and panel
- **Help pages:**
  - Delete `retiring-setup.md` and `building-setup.md`, and fold their text into the new items' pages.
  - Add one `src/help/pages/setup-<item>.md` per new route. `test/app/help.test.ts` requires a help page for every
    page in `sections.ts`.
  - `setup.md` becomes the help for the Setup tab as a whole (D2).
- **E2E tests that open the old Setup or use "Setup sections":**
  - `setup`, `building`, `console`, `m1`, `scenarios`, `planLink`, `charts`, `explain`, `palette`, `planInFile`,
    `compare`, `results`, `tips` and `goals`
  - Also check `navigation`, `a11y` and `help`, which walk the section menus.
- **Specs** (`docs/provisionlens-requirements.md`):
  - FR-UI-19's Building Years, Retiring Years and Setup rows
  - FR-UI-21 ("ssmodel's Retiring Years views (Console, Setup, Results, Compare)")
  - FR-UI-25: Setup gains the scenario tabs (D1)
  - a new decision row for this reorg
  - `docs/provisionlens-plan.md`: a P12 entry and a status line

---

## Tasks

The tasks are milestone **P12: Setup in one place**. Each task is one commit and leaves the app working:
typecheck, lint, the unit tests and the full e2e suite pass.

### P12.1 Setup layout with groups (Accounting and File items)

- Add `src/app/pages/setup/setupItems.ts`, the one registry of Setup items. Each item has:
  - an id, a label, a group, a route and a one-line description
  - what it needs (`file` or `plan`)
  - whether it is scenario-specific
  - its component
  - an optional incomplete check
- The left navigation, `sections.ts` (the tab menu and palette "Go to" entries) and the help coverage test all
  read from the registry.
- Add `SetupLayout`, the left navigation from `SetupView` with group headings. It holds the Setup routes as child
  routes, and the content area scrolls on its own.
- Move Accounts and categories, Role map, Vendors, Paychecks and File settings into the layout, keeping their
  routes. Their outer `PageHeader` and padding change to match the panels' heading style, so every item starts the
  same way.
- Role map shows the incomplete mark when roles have problems (D8). Use the same count as the Home checklist.
- `/setup` opens `uiStore.lastSetupItem` (session only), or Family when it's empty (D2). Until P12.2 adds Family,
  it falls back to Accounts and categories.
- With no file open, the whole tab shows `NoFilePage` (as it does now).
- Tests:
  - rework `setup.e2e.ts` so it walks the nav groups and checks that `/setup` returns to the last item
  - the Role map mark
  - the `navigation`, `a11y` and `help` e2e tests must pass

### P12.2 Plan panels move into Setup; Building and Retiring lose their Setup pages

- Add the Household, Building and Retiring groups' plan items to the registry and routes:
  - `/setup/family`, `/setup/work`, `/setup/projected-earnings`, `/setup/home`
  - `/setup/saving`, `/setup/debts`
  - `/setup/earnings-history`, `/setup/social-security`, `/setup/investment-accounts`, `/setup/inheritances`,
    `/setup/income`, `/setup/expenses`, `/setup/health-care`, `/setup/assumptions`, `/setup/strategy`
- Split `EarningsPanel` into `ProjectedEarningsPanel` and `EarningsHistoryPanel`. Move the IRMAA lookback from
  `HouseholdPanel` into `EarningsHistoryPanel`, and rename the Household panel's title to Family.
- Rename the Healthcare panel to Health care, and the Accounts panel to Investment accounts (D3).
- Update `completeness.ts` (its `SectionId`s and targets) and the incomplete marks in the navigation. Keep "Needed
  for the Console" at the foot of the navigation.
- Show `ScenarioTabs` above the Setup layout whenever the file has a plan. Plan-wide items carry the "shared"
  badge, and Accounting and File items carry none (D1). Keep the life-stage notes.
- In a file with no plan, plan items show the "No plan yet" empty state with "Set up your household" (today's
  `NoHousehold`). Accounting and File items work as before.
- Remove the Setup pages from Building Years and Retiring Years with no redirects (D6). That means:
  - their routes and `sections.ts` entries
  - the `BuildingView` and `RetiringView` cases
  - the palette's "Retirement setup" group
- Replace `uiStore.setupSection` with `lastSetupItem`.
- Delete `SetupView.tsx`, keeping `lifeStageNote` and `LifeStage` in the new layout.
- Update every link and text in the inventory above.
- Help:
  - add `setup-<item>.md` for each new route, with the text of `retiring-setup.md` and `building-setup.md` split
    among them
  - delete those two files
  - update `waterfall.md`
- Tests:
  - update the 14 e2e files listed above
  - unit tests for `completeness` targets and the registry (every old `SectionId` maps to an item)
  - e2e: scenario tabs on Setup, with the "shared" badge on plan-wide items and no badge on Accounting items
  - e2e: Add to Console from a Setup item
  - e2e: undo on a plan item and on a ledger item

### P12.3 Accounts and categories: saved when you leave, with Reset

- The details form saves its name, description, category and role attributes when you leave the selected account
  or category. That includes:
  - selecting another tree item
  - switching the account type tab
  - going to another Setup item or tab
  - closing the file
  - Ctrl+S (flush)
- On `pagehide` it saves on a best-effort basis.
- **Reset** puts back what's saved, and is disabled when nothing has changed.
- Remove the Save button. Pressing Enter in a field still saves.
- A role change applies as soon as it's picked. When it needs confirming, the "Change role / Cancel" notice shows
  then, and Cancel puts the old role back (D4).
- Leaving with an empty name saves the other fields, keeps the old name and shows a short notice (D5).
- Tests: unit or e2e coverage for each way of leaving, Reset, the role change with and without confirmation, and
  the empty name.

### P12.4 Vendors: saved when you leave, with Reset

- Vendors gets the same behaviour as P12.3 for name, description, default account and bank-file matches. Both share
  one helper (`useSaveOnLeave` or similar).
- An empty name works as in D5.
- Tests: as for P12.3.

### P12.5 Specs and plan

- `docs/provisionlens-requirements.md`:
  - FR-UI-19's Building Years row loses "wages and savings", and the Retiring Years row loses "Setup". The Setup
    row lists the five groups.
  - FR-UI-21 drops Setup from the Retiring Years views.
  - FR-UI-25 adds Setup to the pages with scenario tabs.
  - FR-LED-1 and FR-LED-3 note that changes save when you leave.
  - A decision row goes in the open questions table, covering D1–D8.
- `docs/provisionlens-plan.md`: add the P12 tasks and a status line.
- Delete this file once P12 is done, or reduce it to a pointer.

### P12.6 Final audit: nothing forgotten

- Walk the inventory table row by row in the running app, including the sample households, and tick each one.
- These searches must come back empty: `/retiring/setup`, `/building/setup`, `setSetupSection`, `setupSection`,
  `SetupView`, `Years › Setup`, `retiring-setup` and `building-setup`.
- Compare the full list of field labels before and after: a script over `src/app/views/setup/panels/**` and
  `src/app/pages/setup/**` for `label=`, `title=` and `<h3>`. Any label that's gone must be one that was meant to
  go: Household, Earnings, Healthcare and Accounts as panel titles.
- Check a phone-width and a narrow-window screenshot of Accounts and categories. That page has its own tree and
  details panel inside the Setup layout, now with the scenario tabs above it.
