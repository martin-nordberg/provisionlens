# Implementation Plan: ProvisionLens

Status: draft 0.1 (2026-11-23). Implements [provisionlens-requirements.md](provisionlens-requirements.md) draft 0.4.
Requirement IDs in brackets, e.g. [FR-BUD-6], refer to that document. IDs it doesn't define (FR-SS-2, FR-UI-13,
FR-OUT-3 and so on) are ssmodel's, from [requirements.md](requirements.md). Decisions are cited as in the
requirements, e.g. (D: OQ-STO-7).

Each task is sized for about one working session. Every task lists **Covers** (requirement IDs), **Files** (main
modules touched), and **Done when** (the acceptance check, usually tests). Tasks within a milestone are listed in
dependency order. Tasks marked ∥ can run in parallel with the task before them.

The order follows the rebrand assessment's suggested order: spike first, then reach parity with Checquery so the
household can stop running its server, then generalize ssmodel's engine and join the two, then build the new
planning features, then prepare the first release. Everything ships before the first friend uses it
[FR-PRD-8], but the household uses each milestone as it lands.

---

## Conventions

- **Task IDs** are `P<milestone>.<n>`, to keep them apart from ssmodel's `T` tasks in the same history. Commit per
  task: `P1.3: Store worker protocol`.
- **Layout** (target; ssmodel's existing modules stay where they are):

  ```
  src/
    engine/            pure TypeScript, no React/DOM (ssmodel's, generalized)
      budget/          pattern expansion, actuals matching, forecast, cash flow
      building/        wages, contributions and limits, waterfall, loans, self-employment
      goals/           goal model, kinds, funding, flexible-date search
      money/           the one cents ⇄ dollars boundary [NFR-ARCH-12]
    ledger/            domain from Checquery (@checquery/shared/domain), Zod schemas, roles catalog
    store/             storage, no React/DOM
      driver/          DbDriver interface; bunSqlite.ts (tests), wasmSqlite.ts (app) [NFR-ARCH-9]
      actionLog/       change log, encryption, migrations (from Checquery)
      materialized/    in-memory materialized store and its services (from Checquery)
      file/            OPFS working copy, autosave, locks, backups, file handles
      plan/            planning document table, Zod, migrations
    schema/            ssmodel's planning schemas, YAML import/export [FR-STO-9]
    worker/            engine pool (ssmodel) + store.worker.ts and its protocol [NFR-ARCH-8]
    state/             Zustand stores (ssmodel's plus ledger, budget, routing state)
    app/
      shell/           toolbar, section tabs and menus, status bar, router
      pages/           home, past, thisYear, nextYear, goals, building, retiring, setup, help
      components/      grid (shared, incl. register), charts, report template, levers, KPI tiles
    help/              help pages (Markdown), glossary
  data/rules/          federal, SSA, CMS, SC (later NC, GA, FL, NY, VA, PA)
  scripts/samples/     sample household generator [FR-HLP-1]
  test/
    fixtures/          synthetic .plens, .checquery and YAML fixtures; golden outputs
    samples/           generated sample households (e2e and golden summaries) [NFR-TEST-12]
    reference/         ssmodel's reference engine, extended [NFR-TEST-13]
    e2e/               Playwright specs; fsaMock.ts extended for OPFS and locks
  private/             git-ignored real files (the .checquery file, its converted .plens)
  ```

- **Money:** ledger and budget code handles integer cents only; planning code handles float64 dollars only. Values
  cross in `src/engine/money/` and nowhere else [NFR-ARCH-12].
- **Store access:** React code never touches SQLite. It sends typed requests to the store worker and receives
  results and change notifications [NFR-ARCH-8].
- **Engines read roles, not names** [FR-ROLE-7]: no engine or budget code may look at an account's name or category.
- **Definition of done for every task:** `bun run check:all` passes (type-check, Biome, `bun test`, Playwright).
  New rules have unit tests citing their source [NFR-TEST-11]. Tasks that touch the engine keep the current
  household's golden results unchanged, or explain the difference in the commit [NFR-TEST-8]. New pages have a help
  page and tooltips [FR-HLP-11, FR-UI-37]. Only synthetic data in tests and fixtures.

---

## P0 — Spike (decision gate)

Goal: a measured answer to "can a browser open, decrypt, replay and save the real `.checquery` file fast enough?",
before any porting. Throwaway code under `spike/`, except the driver interface.

**P0.1 SQLite WASM in a worker**
- Covers: NFR-ARCH-8, FR-STO-2 (spike).
- Files: `spike/sqliteWorker.ts`, `spike/index.html`.
- Steps:
  - Load the official SQLite WASM build in a dedicated worker; open a database in OPFS (the `opfs` VFS or
    `opfs-sahpool`, whichever performs better).
  - Import a file's bytes into OPFS, open it, run a query, export the bytes again.
  - Hand the exported bytes to a `FileSystemFileHandle` writable.
- Done when: a 1.2 MB SQLite file round-trips byte-identical (apart from SQLite headers) through OPFS and back to a
  user file, with timings recorded.

**P0.2 Browser crypto** ∥
- Covers: FR-STO-5 (spike).
- Files: `spike/crypto.ts`.
- Steps:
  - scrypt from `@noble/hashes` with the parameters stored in Checquery's file meta; AES-GCM through Web Crypto.
  - Decrypt a payload written by Checquery's `node:crypto` code (a synthetic encrypted fixture made with Checquery).
- Done when: payloads decrypt identically to Checquery's server; key derivation time is recorded (target ≤ 2 s on
  the development machine; if slower, note scrypt in WASM as the fallback).

**P0.3 Replay and parity**
- Covers: NFR-TEST-9 (spike), NFR-ARCH-10.
- Files: `spike/replay.ts`.
- Steps: replay a copy of the real file's change log (from `private/`) into an in-memory database in the worker;
  compute Balance Sheet and Income Statement totals for a few dates with Checquery's queries.
- Done when: totals match the Checquery server's for the same dates; open time (decrypt + replay) is recorded.

**P0.4 Gate and decision record**
- Files: `docs/benchmarks.md` (new ProvisionLens section).
- Gate:
  - open ≤ 3 s and save ≤ 1 s for the real file: continue as planned;
  - open 3–10 s: plan snapshotting the materialized store into the file, so opens skip the full replay;
  - decryption impossible or open > 10 s after snapshotting: stop and revisit D2 before P1.
- Done when: the measurements and the decision are written down.

**P0 exit:** the gate decision recorded; the spike code deleted or kept under `spike/` and excluded from the build.

---

## P1 — Storage

Goal: the `.plens` file works end to end in the browser, with Checquery's domain and storage ported and tested,
before any page is rewritten.

**P1.1 Bring in Checquery's domain**
- Covers: NFR-ARCH-11, NFR-TEST-19, D: OQ-DEL-1.
- Files: `src/ledger/**` (from `checquery/packages/shared/src/domain`, `util`).
- Steps: copy the domain (accounts, categories, vendors, transactions, balance assertions, origins, actions, core);
  convert to this repo's Biome style and TypeScript settings; port its domain tests to `bun test`.
- Done when: the domain tests pass here; no SolidJS or server imports remain.

**P1.2 Database driver interface**
- Covers: NFR-ARCH-9.
- Files: `src/store/driver/{DbDriver.ts,bunSqlite.ts,wasmSqlite.ts}`.
- Steps: the small interface Checquery's storage uses (prepare, run, all, get, transaction, export bytes);
  `bun:sqlite` for tests, SQLite WASM for the worker.
- Done when: one shared contract test suite passes against both drivers (the WASM one under Playwright).

**P1.3 Change log and migrations**
- Covers: NFR-ARCH-10, NFR-TEST-19, FR-LED-4.
- Files: `src/store/actionLog/**`.
- Steps: port `ActionLog`, meta, encryption (Web Crypto + noble scrypt, from P0.2) and the migration runner onto the
  driver; port their tests. Origins become a device/user name from the app's settings instead of user plus IP.
- Done when: Checquery's change-log tests pass under `bun test`; an encrypted fixture written by Checquery opens.

**P1.4 Integer cents**
- Covers: D: OQ-LED-2, NFR-ARCH-12.
- Files: `src/store/actionLog/migrations/0004_cents.ts`, `src/ledger/core/money.ts`, `src/engine/money/`.
- Steps: a log migration that rewrites `$#,###.##` amounts to integer cents in every action; domain types use cents;
  the boundary module converts to and from engine dollars.
- Done when: a fixture log migrates with every amount equal to the cent; the boundary has round-trip tests.

**P1.5 Materialized store**
- Covers: NFR-ARCH-10, FR-LED-1, FR-LED-2.
- Files: `src/store/materialized/**`.
- Steps: port `MaterializedStore`, its schema and the CRUD services onto the driver; replay on open.
- Done when: Checquery's materialized-store tests pass; the P0.3 parity check passes in a unit test against a
  synthetic `.checquery` fixture.

**P1.6 Store worker and protocol**
- Covers: NFR-ARCH-8.
- Files: `src/worker/store.worker.ts`, `src/worker/storeProtocol.ts`, `src/state/storeClient.ts`.
- Steps: typed requests (queries, commands), results, errors and change notifications; one in-flight write at a
  time; a client hook for React.
- Done when: an e2e test creates an account through the protocol and sees the change notification.

**P1.7 The `.plens` file: create, open, autosave**
- Covers: FR-STO-1, FR-STO-2, FR-STO-3, FR-STO-7, FR-STO-10, D: OQ-STO-1.
- Files: `src/store/file/{opfs.ts,autosave.ts,handles.ts}`, `src/app/files/*`.
- Steps:
  - New / Open… / Close / Save a copy… and recent files (handles in IndexedDB, permission requested again on
    reopen); "Chromium required" screen.
  - Working copy in OPFS; whole-database write-back after a 5 s pause, on close and when hidden.
  - Crash recovery: offer the working copy when it's newer than the file.
  - Schema version in the file; refuse newer versions; migrations only after confirmation.
  - Manifest file handler for `.plens` (the T6.1 PWA, extended).
- Done when: NFR-TEST-14's autosave-and-reopen and crash-recovery e2e tests pass with the extended FSA mock.

**P1.8 One writer, live second window**
- Covers: FR-STO-4, D: OQ-UI-8, D: OQ-STO-5.
- Files: `src/store/file/lock.ts`, `src/store/file/broadcast.ts`.
- Steps: a Web Lock per file; a second tab or window opens read-only and follows changes through a BroadcastChannel;
  the device heartbeat in the file warns when another device has it open.
- Done when: e2e: a second tab is read-only and shows an edit made in the first within a second.

**P1.9 Encryption settings, recovery key, backups**
- Covers: FR-STO-5, FR-STO-6, D: OQ-STO-2, D: OQ-STO-3, D: OQ-STO-4.
- Files: `src/store/actionLog/encryption/*`, `src/store/file/backup.ts`, `src/app/pages/setup/file/*`.
- Steps: encryption on by default, off with a warning; change password; a recovery key shown once as words, wrapping
  the file key; rolling OPFS backups (last 10) and a backup folder (daily, 30 days plus monthly).
- Done when: NFR-TEST-14's wrong-password, recovery-key and backup-folder e2e tests pass.

**P1 exit:** a `.plens` file can be created, encrypted, edited through the store worker, autosaved, recovered,
backed up and reopened, all in Chromium with no server.

---

## P2 — App shell and ledger parity

Goal: everything Checquery does today, in the new shell, so the household stops running the Checquery server.

**P2.1 Router and app shell**
- Covers: FR-UI-19, FR-UI-20, FR-UI-21, FR-UI-22, FR-UI-23, D: OQ-UI-5, D: OQ-UI-6, D: OQ-UI-14.
- Files: `src/app/shell/*`, `src/app/routes.ts`.
- Steps: TanStack Router with hash history; toolbar; section tabs with page menus; status bar with autosave, lock and
  encryption state; drill-down breadcrumbs; ssmodel's existing views mounted under Retiring Years unchanged.
- Done when: e2e navigates every section by tab and menu, and back/forward and reload keep the page.

**P2.2 Visual system and formatting**
- Covers: FR-UI-28, FR-UI-29, FR-UI-30, FR-UI-27.
- Files: `src/app/theme/*`, `src/lib/format.ts`, `src/app/components/templates/*`.
- Steps: semantic color tokens (actual/projected, variance, goal status, phases); one formatting module for cents,
  dollars, percentages and dates; skeletons for the six page templates.
- Done when: unit tests for formatting; a template gallery page renders in both themes.

**P2.3 Accounts, categories and vendors**
- Covers: FR-LED-1, FR-LED-3, FR-UI-24, D: OQ-UI-12.
- Files: `src/app/pages/setup/accounts/*`, `src/app/pages/setup/vendors/*`.
- Steps: tree pages for the four account types (categories and accounts, inline add/edit, primary flag); vendor list
  with default accounts.
- Done when: e2e creates, renames, moves and deletes categories, accounts and vendors.

**P2.4 Register on the shared grid**
- Covers: FR-LED-3, FR-UI-31, D: OQ-UI-13, D: OQ-LED-7.
- Files: `src/app/components/grid/*`, `src/app/pages/past/register/*`.
- Steps: extend ssmodel's grid with the register's needs: split entries, running balance, posted and cleared dates,
  needs-review flag, vendor autocomplete filling the default account, date shortcuts, the inline calculator.
- Done when: e2e enters, edits, splits and deletes transactions by keyboard only.

**P2.5 Income and Expense Logs, balance assertions** ∥
- Covers: FR-LED-1, FR-LED-3.
- Files: `src/app/pages/past/{incomeLog,expenseLog,assertions}/*`.
- Done when: e2e shows a log per account and a balance assertion that passes and one that fails.

**P2.6 Balance Sheet and Income Statement**
- Covers: FR-LED-2, FR-LED-3, RPT-LED-1, RPT-LED-2 (base versions).
- Files: `src/app/pages/past/{balanceSheet,incomeStatement}/*`.
- Steps: by year, quarter and month; summary and details; net worth as assets minus liabilities.
- Done when: totals match hand-computed values on a fixture [NFR-TEST-16].

**P2.7 Undo, redo and the plain view**
- Covers: FR-LED-11, FR-HLP-6, D: OQ-HLP-6.
- Files: `src/state/ledgerUndo.ts`, `src/app/pages/past/register/*`.
- Steps: compensating actions for ledger edits within a session; a setting for the plain view (default) or the
  accounting view.
- Done when: unit tests for compensating actions; e2e undoes a split edit.

**P2.8 Search in the command palette** ∥
- Covers: FR-UI-26, FR-UI-12.
- Files: `src/app/shell/palette/*`, store worker search query.
- Done when: e2e finds an account, a vendor and a transaction by amount.

**P2.9 Convert the `.checquery` file**
- Covers: FR-MIG-1, NFR-TEST-9, D: OQ-STO-7.
- Files: `src/app/files/convertChecquery.ts`.
- Steps: a one-time import: password, decrypt, replay, write a new `.plens`. Accounts get generic roles for now;
  real roles come in P3.
- Done when: the synthetic `.checquery` fixture converts with matching statements (CI), and the real file converts
  locally with matching statements (recorded, not committed).
- Fallback: if this gets complicated, skip it and move data with P3.9 (accounts and vendors) plus P3.6 (transaction
  import) instead (D: OQ-STO-7).

**P2 exit (switch-over):** the household opens its converted file in the new app and stops using the Checquery
server.

---

## P3 — Accounts, roles and getting data in

Goal: every account has a role, and transactions arrive by import instead of only by hand.

**P3.1 Role catalog**
- Covers: FR-ROLE-1, FR-ROLE-2, FR-ROLE-3, FR-ROLE-4, FR-LED-7, D: OQ-ROLE-1, D: OQ-ROLE-9.
- Files: `src/ledger/roles/catalog.ts`, `src/ledger/roles/validate.ts`.
- Steps: the catalog as typed data (type, cardinality, attributes schema, planning group, indexing, tax meaning,
  budget behavior, engine behavior), including self-employment and property-tax roles; validation of cardinality
  and required roles per household.
- Done when: NFR-TEST-15's validation tests pass.

**P3.2 Roles and attributes on accounts**
- Covers: FR-ROLE-5, FR-ROLE-6, FR-ROLE-9, FR-ROLE-12, D: OQ-ROLE-7.
- Files: `src/ledger/accounts/*`, `src/store/actionLog/migrations/0005_roles.ts`, account editor.
- Steps: role and fact attributes (owner, loan terms, basis, links) on the account entity in the change log;
  default roles on categories; changing a role lists dependents and flags incompatible items.
- Done when: unit tests for role changes; e2e sets roles and attributes in the account editor.

**P3.3 Role map**
- Covers: FR-ROLE-10.
- Files: `src/app/pages/setup/roleMap/*`.
- Steps: roles with their accounts, missing and duplicate roles, generic roles whose names suggest a specific one,
  missing attributes; suggestions the user confirms (also the follow-up to P2.9's generic roles).
- Done when: e2e fixes a missing required role and accepts a suggested one.

**P3.4 Default charts of accounts**
- Covers: FR-LED-8.
- Files: `src/ledger/charts/*.ts`.
- Steps: a few variants (single, family, retired, self-employed) with roles on every account and category.
- Done when: each chart validates with no role-map warnings for its household shape.

**P3.5 Paycheck templates and revaluations**
- Covers: FR-LED-9, FR-LED-10, D: OQ-LED-6, D: OQ-ROLE-6.
- Files: `src/ledger/paychecks/*`, `src/app/pages/setup/paychecks/*`.
- Steps: gross-pay templates with withholding, contributions, employer contributions and net pay; one-click entry;
  revaluation entries for investment accounts against Net Worth.
- Done when: e2e enters a paycheck from a template; savings-rate inputs (gross, contributions) come out right in a
  unit test.

**P3.6 CSV import**
- Covers: FR-IMP-1, FR-IMP-2, FR-IMP-4, FR-IMP-5, D: OQ-IMP-1, D: OQ-IMP-4.
- Files: `src/ledger/import/csv/*`, `src/app/pages/past/import/*`.
- Steps: saved column mappings per institution; date and amount parsing; duplicate detection; all-or-nothing with
  line-numbered errors; deposits matching a paycheck template's net pay offered as that paycheck.
- Done when: unit tests for mappings and duplicates; e2e imports a synthetic bank CSV.

**P3.7 Categorization**
- Covers: FR-IMP-3, D: OQ-IMP-2.
- Files: `src/ledger/import/categorize.ts`, rules editor.
- Steps: user rules, vendor default, history-based suggestion; everything guessed gets needs-review.
- Done when: unit tests for rule order and suggestions.

**P3.8 OFX/QFX import** ∥
- Covers: FR-IMP-1, FR-IMP-2.
- Files: `src/ledger/import/ofx/*`.
- Done when: a synthetic OFX file imports, and re-importing it finds every transaction as a duplicate by FITID.

**P3.9 Accounts and vendors export/import** ∥
- Covers: FR-MIG-3.
- Files: `src/ledger/exchange/*`.
- Done when: a chart exported from one file imports into another, all or nothing, with line-numbered errors.

**P3 exit:** the household's file has roles on every account, no role-map warnings, and this month's transactions
came in by import.

---

## P4 — Ledger reports ∥ (can run alongside P5)

Goal: the ledger reports in the catalog, on one report template.

**P4.1 Report template and framework**
- Covers: FR-RPT-1, FR-RPT-2, FR-RPT-3, FR-RPT-5, FR-RPT-6, FR-RPT-7, FR-ROLE-8, D: OQ-RPT-3, D: OQ-RPT-7,
  D: OQ-RPT-9, D: OQ-RPT-10, FR-UI-22.
- Files: `src/app/components/report/*`, `src/store/materialized/reports/*`.
- Steps: filters bar; periods and comparisons; grouping by tree, role, planning group or vendor; drill-down to a
  filtered register; CSV export; print stylesheet; table equivalent for charts; saved views in the file.
- Done when: e2e drills from a report total to the transactions behind it and exports CSV.

**P4.2 Statements, extended**
- Covers: RPT-LED-1, RPT-LED-2, RPT-LED-8, RPT-LED-9.
- Done when: multi-period and year-over-year columns match hand-computed values [NFR-TEST-16].

**P4.3 Net worth, balances, spending charts**
- Covers: RPT-LED-3, RPT-LED-4, RPT-LED-5, RPT-LED-6, RPT-LED-7, D: OQ-RPT-4.
- Done when: each chart has a table equivalent and correct totals on the fixture.

**P4.4 Vendors, search, giving, review queue**
- Covers: RPT-LED-10, RPT-LED-11, RPT-LED-12, RPT-LED-18.
- Done when: e2e saves a transaction search as a view and reopens it; the giving statement splits deductible and
  non-deductible giving.

**P4.5 Tax, cash flow, savings rate, debt**
- Covers: RPT-LED-13, RPT-LED-14, RPT-LED-15, RPT-LED-16, D: OQ-RPT-6.
- Done when: totals by tax role and the savings rate match hand-computed values.

**P4.6 Investment change and money flow**
- Covers: RPT-LED-17, RPT-LED-19, D: OQ-RPT-5, D: OQ-RPT-8.
- Steps: contributions, withdrawals and market change per account; Sankey of top-level flows (custom SVG if Recharts
  falls short).
- Done when: flows into and out of the Sankey sum to the income statement totals.

**P4.7 Report speed**
- Covers: NFR-RPT-1, NFR-TEST-17.
- Files: `scripts/samples/bigLedger.ts`, `test/e2e/reportSpeed.e2e.ts`.
- Done when: every ledger report renders in under 500 ms on a generated 10-year, 30,000-transaction household.

---

## P5 — Generic household (ssmodel's engine)

Goal: ssmodel's engine works for any supported household shape, with the current household's golden results
unchanged at every step [NFR-TEST-8].

**P5.1 Person 1 and Person 2**
- Covers: FR-RET-1, FR-HH-1, FR-HH-3.
- Files: `src/schema/model.ts`, `src/schema/migrations.ts`, engine and UI wording.
- Steps: schema migration from Primary/Spouse; either adult may be claiming or not yet claiming; names in the UI.
- Done when: the current fixture migrates and its golden results are unchanged.

**P5.2 Filing statuses and survivors**
- Covers: FR-HH-2, FR-HH-5, FR-TAX-8, D: OQ-HH-1, D: OQ-HH-5.
- Files: `src/engine/tax/*`, `data/rules/irs/*`.
- Steps: single and head-of-household brackets, deductions, LTCG, Social Security taxation and IRMAA tiers; the
  status derived per year.
- Done when: rule tests cite IRS sources; a single-adult fixture's taxes match a worked example.

**P5.3 Dependents and child tax items**
- Covers: FR-HH-4, FR-TAX-10 (child tax credit), D: OQ-HH-3, D: OQ-TAX-1.
- Files: `src/engine/household/dependents.ts`, `src/engine/tax/credits.ts`.
- Done when: rule tests for the child tax credit, including its phase-out.

**P5.4 State tax interface**
- Covers: FR-HH-6, FR-TAX-9, FR-TAX-11, D: OQ-TAX-2, D: OQ-TAX-4.
- Files: `src/engine/tax/state/{index.ts,parameterized.ts,sc.ts}`, `data/rules/states/sc.json`.
- Steps: the parameterized state model with code hooks; SC moved behind it; dated residence, switching on
  January 1 after a move; unsupported states explained, not computed.
- Done when: SC results unchanged; a state with no income tax returns zero.

**P5.5 Working-years federal items**
- Covers: FR-TAX-10, FR-BLD-9 (tax part), NFR-TEST-11.
- Files: `src/engine/tax/payroll.ts`, `src/engine/tax/deductions.ts`, `data/rules/irs/*`.
- Steps: payroll taxes (wage base, Medicare, Additional Medicare); pre-tax deductions; student loan interest
  deduction; SC 529 deduction; self-employment tax with the shared wage base and half-SE-tax deduction; simple QBI
  deduction (D: OQ-BLD-34); self-employed health insurance deduction.
- Done when: rule tests cite IRS and SC DOR sources.

**P5.6 Property taxes** ∥
- Covers: FR-TAX-13, D: OQ-TAX-5, D: OQ-TAX-6.
- Files: `src/engine/tax/property.ts`, `data/rules/states/*` (levies-personal-property flag).
- Steps: real and personal property taxes as indexed amounts from the bill; both feed SALT when itemizing.
- Done when: unit tests for indexing and the SALT cap interaction.

**P5.7 Joint claiming search**
- Covers: FR-RET-2, FR-RET-3, NFR-SIM-4, D: OQ-RET-1, D: OQ-RET-2.
- Files: `src/engine/recommend/*`, `src/worker/*`.
- Steps: pairs of claiming quarters; spousal benefits both ways; deterministic prefilter then Monte Carlo on the top
  20; one-person search for a single adult; claiming as an assumption more than 10 years before 62.
- Done when: the search finds the known best pair on a synthetic two-earner fixture, within the NFR-SIM-4 budget.

**P5.8 Trust fund, inheritances, pensions, health before 65**
- Covers: FR-RET-4, FR-RET-5, FR-RET-6, FR-RET-7, D: OQ-RET-3, D: OQ-RET-4, D: OQ-RET-6.
- Files: `src/engine/ss/haircut.ts`, `src/engine/sim/inheritance.ts`, `src/engine/cashflow/*`.
- Steps: Trustees Report cut by default for users under 55; several benefactors; DB pensions as annuities with
  survivor percentage; ACA premium tax credit from rule data.
- Done when: rule tests for the premium tax credit; current golden results unchanged.

**P5.9 Long horizons**
- Covers: NFR-SIM-3.
- Files: `bench/longHorizon.bench.ts`, `docs/benchmarks.md`.
- Done when: a 25-year-old's 70-year plan meets the NFR-SIM-3 targets, or the shortfall and its mitigation are
  recorded.

**P5 exit:** every engine test passes for single, married, head-of-household and widowed shapes; the current
household's golden results are unchanged.

---

## P6 — The plan in the file

Goal: the household's ssmodel plan lives in the `.plens` file and starts from ledger balances.

**P6.1 Planning document storage**
- Covers: FR-STO-8, D: OQ-STO-6.
- Files: `src/store/plan/*`.
- Steps: one versioned JSON document table, validated by Zod, with ssmodel's schema migrations; scenario
  assumptions separate from account facts (D: OQ-ROLE-7).
- Done when: unit tests round-trip the document and run its migrations.

**P6.2 YAML import and export**
- Covers: FR-STO-9, FR-MIG-2, FR-GOAL-40.
- Files: `src/schema/yamlio.ts`, `src/app/files/importYaml.ts`.
- Steps: import a household YAML: people, the plan's accounts matched to ledger accounts or created with roles,
  expenses to planning-group accounts; export for fixtures.
- Done when: the current household YAML imports and its golden results are unchanged.

**P6.3 Plan accounts from roles**
- Covers: FR-LED-5, FR-LED-6, FR-ROLE-7, FR-ROLE-11, FR-HH-7, NFR-ARCH-12.
- Files: `src/engine/model/fromLedger.ts`.
- Steps: build the engine's accounts from roles and attributes; starting balances from ledger balances as of the
  base date, with per-scenario overrides; planned accounts; the base date rule.
- Done when: renaming or moving any account leaves results unchanged [NFR-TEST-15].

**P6.4 Retiring Years in the shell**
- Covers: FR-UI-25, FR-RET-9, FR-UI-35, RPT-RET-1, D: OQ-UI-3.
- Files: `src/app/pages/retiring/*`.
- Steps: ssmodel's Console, Setup, Results and Compare as pages of the Retiring Years menu, reading the file's plan;
  scenario tabs only on scenario pages; life-stage collapsing.
- Done when: ssmodel's existing e2e suite passes against the new shell.

**P6 exit:** the household's retirement plan opens from the `.plens` file with the same recommendation as ssmodel.

---

## P7 — Budget

Goal: this year tracked against a budget, and next year (and the year after) planned month by month.

**P7.1 Budget entities**
- Covers: FR-BUD-1, FR-BUD-2, FR-BUD-3, FR-BUD-4, FR-BUD-5, D: OQ-BUD-2, D: OQ-BUD-3, D: OQ-BUD-4, D: OQ-BUD-18.
- Files: `src/ledger/budget/*`, `src/store/actionLog/migrations/0006_budget.ts`.
- Steps: budgets with status; lines on accounts or categories, optional vendor; rollups from the category tree; up to
  three open budgets.
- Done when: unit tests for rollups and the category-line rule.

**P7.2 Pattern engine and calendar expansion**
- Covers: FR-BUD-6, FR-BUD-7, FR-BUD-8, FR-BUD-9, FR-BUD-10, FR-BUD-11, NFR-TEST-10, NFR-SIM-5, D: OQ-BUD-6,
  D: OQ-BUD-7, D: OQ-BUD-8.
- Files: `src/engine/budget/{patterns.ts,expand.ts,profiles.ts}`.
- Steps: recurring, seasonal, one-time, irregular, percentage and loan-payment patterns; every frequency and
  duration; steps; weekend shifting; seasonal profiles summing to the cent.
- Done when: NFR-TEST-10's calendar tests pass; a 300-line budget expands in under 50 ms.

**P7.3 Loan payments and percentage lines**
- Covers: FR-BUD-6 (loan payment, percentage), FR-BUD-22, D: OQ-BUD-11, D: OQ-BUD-16.
- Files: `src/engine/budget/loanPayment.ts`, `src/engine/building/loans.ts` (shared amortization).
- Done when: a mortgage payment splits into interest and principal matching an amortization table; giving at 10% of
  gross follows budgeted and actual income.

**P7.4 Budget editor**
- Covers: FR-BUD-13, FR-BUD-14, D: OQ-BUD-1.
- Files: `src/app/pages/nextYear/editor/*`.
- Steps: grid of lines by category against months; pattern inspector; paste; live surplus or shortfall checks.
- Done when: e2e builds a small budget by keyboard and paste.

**P7.5 Starting a budget**
- Covers: FR-BUD-12, FR-BUD-1 (draft chaining), D: OQ-BUD-13, D: OQ-BUD-14, D: OQ-BUD-19, RPT-LED-9.
- Steps: from last year's budget rolled forward, from actuals (averages or same month), from a template, or blank;
  next year from this year's forecast, the year after from next year's draft.
- Done when: unit tests for each starting point.

**P7.6 Actuals, budget vs. actual, forecast**
- Covers: FR-BUD-15, FR-BUD-16, FR-BUD-17, FR-BUD-18, D: OQ-BUD-5, D: OQ-LED-7, RPT-BUD-1, RPT-BUD-2,
  RPT-BUD-5.
- Files: `src/engine/budget/{actuals.ts,forecast.ts}`, `src/app/pages/thisYear/*`.
- Done when: variance and forecast totals match hand-computed values; unbudgeted accounts appear.

**P7.7 Cash flow, sinking funds, rollover**
- Covers: FR-BUD-19, FR-BUD-20, FR-BUD-21, D: OQ-BUD-9, D: OQ-BUD-10, RPT-BUD-3, RPT-BUD-8.
- Done when: unit tests for earmark balances and rollover; the cash-flow chart flags a month below the floor.

**P7.8 Budget reports**
- Covers: RPT-BUD-4, RPT-BUD-6, RPT-BUD-7, RPT-BUD-9, RPT-BUD-10, FR-BUD-22.
- Done when: each report has a table equivalent and correct totals.

**P7.9 Estimated tax and the plan link**
- Covers: FR-BUD-23, FR-BUD-24, FR-BUD-25, FR-TAX-12, D: OQ-BUD-12, D: OQ-BUD-17.
- Files: `src/engine/budget/toPlan.ts`.
- Steps: next year's budget as plan year 1 (the year after's as year 2), by planning group with indexing after;
  goal-linked lines as contributions; the engine's estimated tax beside withholding.
- Done when: a fixture's plan year 1 totals equal its budget's annual totals.

**P7 exit:** the household runs this year's budget against actuals and has next year's draft feeding the plan.

---

## P8 — Building Years engine

Goal: one simulation from the base date through retirement, with wages, saving and the allocation waterfall.

**P8.1 Wages and contributions**
- Covers: FR-BLD-1, FR-BLD-2, D: OQ-BLD-10, D: OQ-BLD-11, D: OQ-BLD-12, D: OQ-BLD-19.
- Files: `src/engine/building/{wages.ts,contributions.ts}`, `data/rules/irs/limits.json`.
- Steps: wages with growth and dated changes, extending earnings records; contributions with two-tier match;
  deferral, catch-up and age 60–63 limits; Roth catch-up rule; IRA and HSA limits; phase-outs.
- Done when: rule tests cite IRS sources for every limit.

**P8.2 Loans**
- Covers: FR-GOAL-5, FR-GOAL-6, FR-GOAL-7, D: OQ-BLD-7, D: OQ-BLD-9.
- Files: `src/engine/building/loans.ts`.
- Steps: monthly amortization inside each year; avalanche, snowball and targeted extra payments; refinance as a
  dated change; forgiveness date and amount.
- Done when: payoff dates and total interest match amortization tables for each strategy.

**P8.3 One timeline**
- Covers: FR-BLD-3, D: OQ-BLD-1, D: OQ-BLD-20.
- Files: `src/engine/sim/path.ts`, `src/engine/sim/yearStep.ts`.
- Steps: the working years before each retirement date, then ssmodel's retirement logic, sharing balances, taxes and
  random draws; budget years from the budget engine.
- Done when: a near-retiree's results are unchanged; a 30-year-old's path runs to the end of life.

**P8.4 Allocation waterfall**
- Covers: FR-BLD-4, D: OQ-BLD-2, D: OQ-BLD-27.
- Files: `src/engine/building/waterfall.ts`.
- Steps: surplus by the user-ordered priority list (default order); shortfall draws in a user-set order and flags.
- Done when: unit tests for each step of the default order and for a shortfall year.

**P8.5 Self-employment**
- Covers: FR-BLD-8, FR-BLD-10, FR-BLD-11, D: OQ-BLD-13, D: OQ-BLD-35, D: OQ-BLD-36, D: OQ-BLD-37.
- Files: `src/engine/building/selfEmployment.ts`.
- Steps: projected net profit; earnings record; SEP IRA and solo 401(k) limits sharing the deferral limit; estimated
  payments with safe-harbor suggestions.
- Done when: rule tests cite IRS sources; a self-employed fixture's taxes match a worked example.

**P8.6 Outputs, levers, uncertainty, Console**
- Covers: FR-BLD-5, FR-BLD-6, FR-BLD-7, FR-UI-21 (shared Console), D: OQ-UI-4, D: OQ-BLD-3, D: OQ-BLD-21.
- Files: `src/app/pages/building/*`, Console components.
- Steps: one Console with a phase selector; levers for targets, savings rates, retirement dates and wage growth;
  baseline ghost across both phases; household outputs (net worth bands, savings rate, debt-free date).
- Done when: e2e moves a savings-rate lever and sees the effect in both phases.

**P8.7 Reference engine and speed**
- Covers: NFR-TEST-13, NFR-SIM-3.
- Files: `test/reference/*`, `bench/*`.
- Done when: the differential tests cover wages, contributions, the waterfall and loans; NFR-SIM-3 is re-measured.

**P8 exit:** the household's plan runs from next year's budget through both retirements in one simulation.

---

## P9 — Goals

Goal: every goal kind, funded in either phase, on one Goals page.

**P9.1 Goal model and funding**
- Covers: FR-GOAL-1, FR-GOAL-10, FR-GOAL-36, FR-GOAL-37, FR-GOAL-38, FR-GOAL-39, FR-RET-9, D: OQ-BLD-28,
  D: OQ-BLD-31.
- Files: `src/engine/goals/{model.ts,fund.ts}`, `src/store/plan/*`.
- Steps: kind, target, index, priority, importance, funding accounts, contribution plan; waterfall funding while
  working, withdrawals in retirement; must-haves counting toward success; the optional nice-to-have skip.
- Done when: unit tests for funding in each phase and for must-have failure counting.

**P9.2 Goals page and goal detail**
- Covers: FR-UI-19 (Goals), RPT-BLD-1, RPT-BLD-2, RPT-BLD-7, FR-UI-24.
- Files: `src/app/pages/goals/*`.
- Done when: e2e adds a goal, sees it on the timeline and opens its detail.

**P9.3 Flexible dates**
- Covers: FR-GOAL-11, D: OQ-BLD-22.
- Files: `src/engine/goals/earliestDate.ts`.
- Done when: the earliest affordable date matches a brute-force Monte Carlo check on a fixture.

**P9.4 Emergency fund, college, K–12**
- Covers: FR-GOAL-2, FR-GOAL-3, FR-GOAL-12, D: OQ-BLD-4, D: OQ-BLD-5, D: OQ-BLD-6, D: OQ-BLD-17, D: OQ-BLD-23,
  RPT-BLD-6.
- Files: `src/engine/goals/kinds/{emergency,college,k12}.ts`, `data/rules/college/*`, `data/rules/states/sc.json`.
- Done when: rule tests cite sources for college presets and 529 rules.

**P9.5 House purchase, second home, rent vs. buy**
- Covers: FR-GOAL-4, FR-GOAL-19, FR-GOAL-41, D: OQ-BLD-8, D: OQ-BLD-38, RPT-BLD-10.
- Files: `src/engine/goals/kinds/{house,secondHome}.ts`, `src/engine/goals/rentVsBuy.ts`.
- Steps: purchase events creating planned home and mortgage accounts; PMI; carrying costs; rent vs. buy as a pair of
  generated scenarios.
- Done when: the break-even year matches a hand-built spreadsheet for a fixed-return case.

**P9.6 Debts and mortgage paydown goals**
- Covers: FR-GOAL-5, FR-GOAL-6, FR-GOAL-7, FR-GOAL-22, RPT-BLD-4, RPT-BLD-5.
- Done when: the debt-free date and the extra payment needed match P8.2's loan engine.

**P9.7 Vehicles, children, family kinds**
- Covers: FR-GOAL-8, FR-GOAL-9, FR-GOAL-13, FR-GOAL-14, FR-GOAL-15, FR-GOAL-16, D: OQ-BLD-16, D: OQ-BLD-24.
- Done when: a new-child goal adds a dependent, childcare and the child tax credit in its year.

**P9.8 Home projects and repair reserve**
- Covers: FR-GOAL-17, FR-GOAL-18, FR-GOAL-31, D: OQ-BLD-25.
- Done when: a repair reserve spends on each component's due years through retirement.

**P9.9 Independence and the shape of retirement**
- Covers: FR-GOAL-20, FR-GOAL-21, FR-GOAL-30, FR-GOAL-32, FR-GOAL-33, FR-GOAL-34, FR-GOAL-35, FR-RET-8,
  D: OQ-BLD-26, D: OQ-BLD-33, RPT-BLD-9, RPT-RET-3.
- Done when: the financial independence target comes from the plan's spending, with the bridge check; the earliest
  retirement date search works for both adults.

**P9.10 Giving and legacy**
- Covers: FR-GOAL-23, FR-GOAL-24, FR-GOAL-25, FR-GOAL-26, D: OQ-BLD-27, D: OQ-BLD-29, RPT-LIFE-6.
- Done when: gift bunching compares itemizing every N years with giving yearly, using FR-TAX-6.

**P9.11 Education, trips, children's accounts**
- Covers: FR-GOAL-27, FR-GOAL-28, FR-GOAL-29, D: OQ-BLD-30.
- Done when: child-owned accounts show in net worth but not in money available for goals.

**P9.12 Convert ssmodel's one-time expenses**
- Covers: FR-GOAL-40, D: OQ-BLD-32, NFR-TEST-8.
- Done when: the current household's one-time expenses and sale plan become goals, with golden results unchanged.

**P9.13 Whole-life reports**
- Covers: RPT-LIFE-1, RPT-LIFE-2, RPT-LIFE-3, RPT-LIFE-4, RPT-LIFE-5, RPT-BLD-3, RPT-BLD-8, RPT-BLD-11, FR-RPT-4,
  FR-RPT-8.
- Steps: the past-and-future net worth chart (ledger net worth joined to the projected fan at "today"), income
  sources, taxes and spending over life, Compare extended to goals.
- Done when: the net worth chart's past matches RPT-LED-3 and its future matches the Console's fan.

**P9 exit:** every goal kind is available; the household's goals are on one timeline with probabilities.

---

## P10 — Help, samples and onboarding

Goal: someone who has never seen the app can try it, set up a file and find help on every page.

**P10.1 Sample generator**
- Covers: FR-HLP-1, FR-PRD-5, NFR-TEST-12, D: OQ-HLP-3, D: OQ-HLP-4, D: OQ-HLP-7.
- Files: `scripts/samples/*`, `test/samples/*`.
- Steps: seeded generator for the eight households (years of ledger history, budgets, goals, plan), dates shifted
  so "this year" is current, hand-tuned overrides per sample.
- Done when: each sample regenerates identically from its seed, opens with no warnings, and has a golden summary and
  e2e coverage of its main pages.

**P10.2 Try a sample** ∥
- Covers: FR-HLP-2.
- Done when: e2e opens a sample with no password, edits it, and "Save a copy…" makes a real file.

**P10.3 Onboarding wizard**
- Covers: FR-HLP-3, FR-LED-8, FR-PRD-4.
- Files: `src/app/pages/onboarding/*`.
- Done when: e2e completes the wizard for a single adult and a family, each step skippable.

**P10.4 Home dashboard and checklist**
- Covers: FR-UI-34, FR-HLP-4, FR-HLP-5, D: OQ-UI-2, D: OQ-HLP-1.
- Files: `src/app/pages/home/*`.
- Done when: the checklist tracks setup tasks and hides when done; every page has an empty state.

**P10.5 Help system**
- Covers: FR-HLP-7, FR-HLP-8, FR-HLP-9, FR-HLP-10, FR-HLP-11, D: OQ-HLP-2, D: OQ-HLP-5.
- Files: `src/help/**`, `src/app/components/help/*`.
- Steps: Markdown pages built into the app; side panel and F1; search; glossary terms; the optional Stewardship
  section; FR-UI-36 explain-a-number extended to budget totals and goal projections.
- Done when: NFR-TEST-18's help-link check passes on every page.

**P10.6 Diagnostics and release notes** ∥
- Covers: FR-HLP-12, FR-PRD-2, FR-PRD-6.
- Done when: "copy diagnostics" contains no household data (unit test over its output).

---

## P11 — First release

Goal: the first release to family and friends [FR-PRD-8].

**P11.1 Rebrand**
- Covers: FR-UI-32, FR-UI-33, D: OQ-UI-11.
- Files: `vite.config.ts` (manifest), `public/icons/*`, `index.html`, copy across pages.
- Steps: ProvisionLens name, wordmark and icon (made in-house); tagline; `.plens` as the only file handler; a pass
  over wording for voice.
- Done when: the PWA e2e test checks the new manifest and icons.

**P11.2 Accessibility pass**
- Covers: NFR-UI-3, NFR-TEST-18, D: OQ-UI-10.
- Done when: axe checks pass on every page in both themes; every action is reachable by keyboard.

**P11.3 Hosting and releases**
- Covers: FR-PRD-1, FR-PRD-2, FR-PRD-3, FR-PRD-7, D: OQ-PRD-2, D: OQ-PRD-3.
- Steps: static hosting on Cloudflare (Workers static assets) behind Cloudflare Access (private repo); versioned releases with in-app notes; the yearly
  rule-update checklist in `docs/rule-data.md`; the disclaimer on first run.
- Done when: a release deploys from CI and an installed app picks up the update through the reload prompt.

**P11.4 Repository rename and docs**
- Covers: D: OQ-DEL-1, D: OQ-DEL-2.
- Steps: rename the GitHub repo and package (with the owner's go-ahead); update `CLAUDE.md`, README and doc links;
  archive Checquery's repo.
- Done when: CI is green under the new name.

**P11.5 Release check**
- Covers: FR-PRD-8, NFR-TEST-8, NFR-TEST-12.
- Steps: the whole requirements document walked through against the app, gaps fixed or recorded; every sample
  household reviewed; the household's own file checked.
- Done when: the gap list is empty or each remaining item is agreed as a known issue.

**P11 exit:** the first friend installs the app.

---

## P12 — Setup in one place

Goal: every fact about the household and the file is set in the one Setup tab, laid out one way, and nothing needs a
Save button (D: OQ-UI-15). The inventory of what moved, and the decisions behind it, are in
`docs/setup-consolidation.md`.

**P12.1 Setup layout with groups**
- Covers: FR-UI-19, FR-ROLE-10.
- Steps: a registry of Setup items; a grouped list on the left with a route per item; the ledger and file pages move
  in; `/setup` opens the last item; Role map is marked while roles have problems.

**P12.2 Plan panels move into Setup**
- Covers: FR-UI-19, FR-UI-21, FR-UI-25.
- Steps: ssmodel's panels become the Household, Building and Retiring items (Earnings split into Projected earnings
  and Earnings history, which also takes the IRMAA lookback); the scenario tabs show across Setup; Building Years and
  Retiring Years lose their Setup pages, with no redirects; links, help and tests follow.

**P12.3 Accounts and categories: saved when you leave, with Reset**
- Covers: FR-LED-3, FR-LED-11.

**P12.4 Vendors: saved when you leave, with Reset**
- Covers: FR-LED-3.

**P12.5 Specs and plan**

**P12.6 Final audit**
- Done when: every row of the inventory is reachable, and the field labels before and after match except the four
  panel titles meant to go.

## P13 — Results by phase

Goal: Building Years › Results and Retiring Years › Results each show their own phase, and the Building Years page
shows the working years' saving, debt, goals and net worth year by year (D: OQ-UI-16). Columns, tiles and decisions are
in `docs/results-by-phase.md`.

**P13.1 Phase filter**
- Covers: FR-UI-21, FR-OUT-4.
- Steps: Results takes a phase and crops its rows with the Console's `phaseRange`; the hand-off year is marked in both;
  a household with no working years gets a note on Building Years › Results and the whole timeline on Retiring
  Years › Results; Building Years drops the claiming date and uses the Console's recommended claim.

**P13.2 Building Years columns from existing fields**
- Covers: FR-BLD-5, FR-OUT-4, FR-OUT-7.
- Steps: the 19 new columns that read `YearRow`; all-zero columns hidden; a Columns menu by group; CSV export writes
  the columns shown.

**P13.3 Building Years tiles and the Limits used tab**
- Covers: FR-BLD-5, RPT-BLD-8.

**P13.4 Engine fields**
- Covers: FR-BLD-1, FR-BLD-5, FR-BLD-9, FR-GOAL-20.
- Steps: wages per adult, self-employment profit, self-employment tax, interest paid, tax saved by pre-tax saving and
  retirement readiness recorded in `YearRow`, with unit tests and Explain breakdowns; their columns added.

**P13.5 Specs, help and plan**
- Done when: FR-OUT-4 and FR-BLD-5 match what shipped, both Results pages have help, and every new column has a
  tooltip.

## P14 — Table styles

Goal: every table uses one of three styles, each for a purpose: report, compact report and entry (D: OQ-UI-17). The
inventory, rules and decisions are in `docs/table-styles.md`.

**P14.1 Style module and helpers**
- Covers: FR-UI-28.
- Steps: `src/app/components/table/tableStyles.ts`, a `TableHeading` (tooltip, or a screen-reader label for an icon
  column) and a `CompactTable`, with unit tests.

**P14.2 Report tables**
- Covers: FR-UI-28, FR-RPT-1.
- Steps: `ReportTable` (with a visible "Account" heading), `DataTable`, the ledger lists, the budget summaries,
  Compare, Explain and chart data; printing checked on the statements.

**P14.3 Compact tables**
- Steps: the Building Years and Goals tables move to `CompactTable`; no browser-default bold, no monospace.

**P14.4 Entry tables**
- Covers: FR-UI-28, FR-UI-31.
- Steps: `DataGrid` (sans tabular figures), the register and transaction search: one frame radius, blue headings on a
  grey band, a labelled pencil column.

**P14.5 Audit**
- Done when: no visibly blank heading outside icon columns and no `font-mono` in any table (an e2e check over every
  page); contrast passes in both themes; screenshots of each style.

---

## P15 — One set of concepts from ledger to plan

Goal: every fact the ledger holds (balances, loans, the home, pay, pensions, spending) reaches the plan from the
ledger, and the plan keeps only assumptions about the future, planned entries for what doesn't exist yet, and
visible per-scenario overrides (D: OQ-ROLE-11). The analysis, decisions (Q1–Q25) and the
shared design are in `docs/unification.md`; the tasks below cite its proposals as U1–U9.

**How the work runs.** The design's pieces every task uses: the stored `PlanDocument` and the engine's
`EngineHousehold` split apart, with `assemblePlan(doc, facts)` between them; `LedgerFacts`; plan migrations that may
read the ledger; and an override on every linked entry ("How it's built" in `docs/unification.md`).

- **Migrating tasks** (P15.2–P15.4, P15.6–P15.8 and P15.10) changed the stored plan. Their pauses are all cleared:
  the owner's file reached schema 11 with no migration notes, and P15.13 removed the migrations. Each one:
  - migrates with results unchanged: the eight samples' deterministic results and Monte Carlo goldens are identical
    before and after (NFR-TEST-12), and anything the migration can't place stays a planned entry with a note;
  - ships in a release, and then **work on the next migrating task waits** until the owner has opened the real file,
    run `scripts/planCheck.ts` on it (before-and-after year table and recommendation), read the migration notes, and
    saved or cleared each override. A non-migrating task can go ahead during a pause.
- **Every task** updates its help pages, tooltips and requirements (the FRs it names), and the status section below.

**P15.1 One vocabulary and the "from the ledger" field** (U7, U8)
- Covers: FR-UI-19, FR-LED-6, FR-GOAL-10.
- Steps:
  - the vocabulary table in `docs/unification.md` (U7) applied to labels, tooltips, help, the glossary and reports:
    needs and wants for spending, must-have and nice-to-have for goals, Accounts in the plan, Spending, Other
    income; page routes and stored field names are left alone;
  - a `LedgerValue` component (`src/app/components/`): the value, "from *account*, as of *date*" with a link to the
    register or account editor, **Override in this scenario** and **Use the ledger's**, and a warning with a link
    when the ledger lacks the fact; **Save to the account** writes a role attribute through the normal ledger
    command;
  - Accounts in the plan moves from `balanceFrom` to `LedgerValue` in the UI, with the schema unchanged.
- Done when: unit tests for the component's states; an e2e test overrides a balance, resets it, and undoes both;
  the glossary has no entry for an old term without "now called…". No pause.

**P15.2 Plan document, ledger facts and ledger-aware migrations** (foundation)
- Covers: FR-LED-5, FR-LED-6, FR-BUD-23, FR-STO-3.
- Decisions: Q24 in `docs/unification.md`.
- Steps:
  - split `PlanDocument` (stored, versioned) from `EngineHousehold` (today's `HouseholdFile` shape, the engine's
    input, still read from YAML by engine tests and fixtures); at first they're identical;
  - `LedgerFacts` (`src/engine/model/ledgerFacts.ts`): accounts with roles and attributes, balances the day before
    the base date, last year's actual totals per income and expense account, and the budgets for years 1 and 2;
    built in one place for the app (merging `src/state/scenario.ts`'s and `src/state/budgetLink.ts`'s builders) and
    from fixtures in tests;
  - `assemblePlan(doc, facts)` in `src/engine/model/assemble.ts`, replacing `planWithLedger` and `planWithBudget`;
    every engine call site (worker pool, Consoles, reports, goals) goes through it;
  - plan migrations take an optional `LedgerFacts`: `migrate(raw, from, notes, facts?)`. The store worker's
    `planGet` builds the facts from the materialized store before migrating, and stops with an error if the file has
    no ledger (D: OQ-ROLE-11);
  - the override pattern's first use: accounts' `balanceFrom: 'entered'` and `balance` become `override.balance`
    (schema v+1);
  - `scripts/planCheck.ts`: opens a `.plens` file (password prompted), migrates in memory, prints the deterministic
    year table and recommended claim before and after; writes nothing.
- Done when: the samples' results are identical through `assemblePlan`; a migration test with a ledger fixture; the
  owner's file passes `planCheck` with no differences.

**P15.3 Debts and the mortgage from loan accounts** (U1)
- Covers: FR-GOAL-5, FR-GOAL-7, FR-ROLE-5, FR-ROLE-11, FR-BUD-23.
- Steps:
  - every account in a loan role is a plan debt: balance from the ledger, rate, payment, term and kind from its role
    attributes; a credit card only when it has a rate and payment (Q2); variable rates are one rate plus dated
    refinances (Q3);
  - the mortgage leaves `home`: it's the debt in the `mortgage` role whose `securedBy` is the home account. The
    engine's mortgage handling (extra principal, payoff at the home's sale, interest for itemizing) keys off the
    role in `assemblePlan`'s output, so the engine sees the same inputs as before;
  - the scenario keeps per debt only refinances, forgiveness, extra principal and lump sums (and overrides); the
    payoff strategy is unchanged; planned debts stay as planned entries;
  - migration: match each plan debt and the home's mortgage to a loan account by `ledgerAcctId`, then by kind and
    balance; differing facts become overrides; unmatched debts stay planned;
  - Debts page: loan accounts with their facts as `LedgerValue`s, scenario columns editable; Home loses its mortgage
    fields and links to the mortgage's row; a loan without a rate or payment is flagged on Debts and in the role map.
- Done when: samples identical (fixing a sample's generator where its ledger and plan disagreed, explained in the
  commit); the budget's year-1 loan payments and the plan's year-1 debt service agree for every sample.

**P15.4 The home from its account** (U2)
- Covers: FR-ROLE-5, FR-LED-9, FR-BUD-23.
- Steps:
  - the home's value is the `primary-home` account's balance and its basis the account's cost-basis attribute;
    appreciation, the sale plan and replacement costs stay in the scenario;
  - home costs come from the budget's lines on property tax, insurance, upkeep and HOA roles, growing with the
    home's value, replacing `toPlan.ts`'s rule that a home drops the budget's housing lines; a planned home (a future
    purchase) keeps entered costs;
  - migration: link the scenario's home to the `primary-home` account; a differing value, basis or cost becomes an
    override.
- Done when: samples identical; a test that a home's sale stops its budgeted costs.

**P15.5 Other real estate** (U2, Q4)
- Covers: FR-ROLE-4, FR-ROLE-5, FR-TAX-13.
- Decisions: Q21 in `docs/unification.md`.
- Steps:
  - `other-real-estate` accounts join the plan as illiquid assets: value from the ledger, appreciation and an
    optional sale plan in the scenario, carrying costs from budget lines linked to the property, rental income from
    its income account (ordinary income, no depreciation);
  - a sale's capital gain from the account's cost basis, with proceeds to a chosen account; projected net worth and
    Results include the property;
  - reuse inherited real estate's model (`InheritedRealEstate`) where it fits.
- Done when: unit tests for appreciation, carrying costs, rental tax and sale, citing IRS Pub. 544 and 527; a sample
  household with a cabin or rental shows it in Results. Depreciation and recapture are added to "After the first
  release". No pause: no existing plan data moves.

**P15.6 Pensions, annuities and other income from income accounts** (U4)
- Covers: FR-RET-7, FR-ROLE-4, FR-ROLE-5, FR-ROLE-11.
- Steps:
  - the `pension` and `annuity` roles gain attributes: monthly amount, start date, COLA, survivor percentage, and
    taxable share or exclusion ratio with basis (a role catalog change, with a ledger migration that adds nothing:
    the attributes start empty, FR-ROLE-2);
  - each account in those roles is a plan annuity; a pension that hasn't started and has no account is planned;
    income streams link to other-income accounts the same way;
  - Other income page: `LedgerValue`s, plus "received $X last year; the plan expects $Y" once payments start;
  - migration: link each plan annuity and stream to an income account by owner and label; the plan's figures become
    overrides, and Setup offers **Save to the account** for each, since the ledger has none of them yet.
- Done when: samples identical; after the owner saves the overrides to the accounts, the file has no override left
  on Other income.

**P15.7 Pay and saving from paycheck templates; Work and pay** (U3)
- Covers: FR-BLD-1, FR-BLD-2, FR-LED-10, FR-SS-2.
- Decisions: Q18, Q22 in `docs/unification.md`.
- Steps:
  - paycheck templates gain a pay frequency (Q18), defaulting from the budget's wage line; a ledger migration fills
    it where the budget shows it;
  - salary defaults to gross per paycheck times paychecks per year; contributions default from the template's lines
    to retirement and HSA accounts, kept as a share of gross and capped at the IRS limits (Q22), with the Roth share from each account's role;
    the match stays entered and is checked against the template's employer lines;
  - Work keeps growth, dated changes, bonuses and the retirement date; a raise that has happened is a template edit
    (Q6);
  - **Work and pay** replaces Work and Projected earnings: Projected earnings' year table becomes its advanced view
    (Q7); routes, Setup items, help and tests follow;
  - migration: link each adult's work to their wage accounts; a salary or contribution that differs from the template
    becomes an override.
- Done when: samples identical; Social Security earnings records unchanged for every sample; an e2e test edits a
  paycheck template and sees the plan's salary follow; a unit test that a contribution share growing with pay stops
  at the year's IRS limit, with the warning.

**P15.8 Goals and the budget** (U6)
- Covers: FR-GOAL-1, FR-GOAL-40, FR-BUD-20, FR-BUD-24.
- Steps:
  - FR-BUD-24: a budget line to a goal's funding account is that goal's year-1 contribution, shown on the goal as
    `LedgerValue`-style "from the budget";
  - an earmark (sinking fund) can be linked to a goal, so its balance is the goal's starting point;
  - Goals shows progress from this year's actual saving next to the plan;
  - when a year's budget is started, goals spending in that year are offered as one-time lines linked to the goal
    (Q12); goals may repeat for life (Q13);
  - migration: every one-time expense item becomes a goal (`convert.ts`'s rules, now automatic); the converter's
    offer goes.
- Done when: samples identical; a goal funded by a budget line shows the same year-1 contribution in the budget and
  the plan.

**P15.9 Spending by planning group** (U5, engine side)
- Covers: FR-BUD-23, FR-LED-7.
- Decisions: Q19 in `docs/unification.md`.
- Steps:
  - the stored model for spending: the base from the budget's planning groups (years 1 and 2), and dated **spending
    changes** per group or per budget account (amount or percent, start, end, indexing, in today's dollars, Q11);
  - `assemblePlan` turns base and changes into the engine's expense items, with survivor scaling by group (Q19) and
    taxes, healthcare and personal property tax excluded as now;
  - the needs and wants levers scale the groups;
  - added alongside the current model; nothing migrates yet.
- Done when: unit tests that a base plus changes assembles to the same items a hand-written plan has; samples
  identical. No pause.

**P15.10 One spending model: migration and the Spending page** (U5)
- Covers: FR-BUD-23, FR-UI-19.
- Decisions: Q20 in `docs/unification.md`.
- Steps:
  - migration: `expensesFrom` and the entered lists go. Each entered item becomes a spending change on its group (by
    its account's role, else its needs-or-wants list); a scenario that used entered expenses keeps each group's
    entered total as an override (Q20) and lists its differences from the budget;
  - the Spending page: per group, the budget's figure, the scenario's changes on a timeline, and the excluded groups
    explained; no budget points to Next Year's budget (D: OQ-ROLE-11).
- Done when: samples identical; the owner's file shows the same results, with each override listed for review.
  The largest migration: the pause after it is the longest.

**P15.11 Setup and the order of work** (U9, Q1, Q15)
- Covers: FR-UI-19, FR-HLP-3, FR-HLP-4.
- Steps:
  - Setup's list as in U9: household facts, then Building Years, then Retiring Years, with Home folded into Accounts
    in the plan if it has nothing left of its own;
  - the order of work: Home and the Getting started checklist lead from ledger to budget to goals to retirement;
    a plan page whose facts are missing says where they're entered, with a link, instead of offering inputs;
    onboarding builds in that order;
  - Setup's red marks follow the facts (a loan without a rate marks Debts and the role map, not just one).
- Done when: the Setup audit test (`setup.e2e.ts`) updated; every item reachable; a new household's checklist walks
  the four steps in order. No pause.

**P15.12 Pension decisions** (Q9)
- Covers: FR-RET-7 (extended with a pension choice).
- Decisions: Q23 in `docs/unification.md`.
- Steps:
  - a pension account can carry a pending choice among options: a lump sum, single life, joint and survivor at a
    percentage, each with its amounts and start date;
  - the Retiring Years Console compares the options as it compares claiming dates, with a lump sum rolled into a
    traditional IRA, and recommends one; Explain shows why;
  - choosing an option writes it to the account's attributes.
- Done when: unit tests for each option's cash flows and survivor effects; a sample with a pending choice shows a
  recommendation. No pause: a new field, no data moves.

**P15.13 Retire the migration code**
- Covers: FR-STO-3, NFR-TEST-8.
- Decisions: Q25 in `docs/unification.md`.
- Starts only when the owner's file is at the final schema version and every override from P15.2–P15.10 has been
  saved or kept on purpose.
- Steps: remove every plan migration (v1 onward), the ledger-aware migration context, the legacy schema fields and
  their fixtures; set the oldest supported plan version to the current one, so an older plan is refused with a
  message, as a newer one is today; `scripts/planCheck.ts` goes too.
- Done when: `bun run check` passes; no reference to a removed field remains; opening the owner's file shows no
  migration notes.


## P16 — One transaction date

Goal: a transaction has one date, the one its statement shows (D: OQ-LED-10). The cleared date goes, and the
register, balance assertions, reports and budget actuals all read the same date. The options and the reasons are in
`docs/cleared-transactions.md` (option 1); the change-log migration's rule and code sketch are in its "Migration"
section.

- **The migration keeps the later date.** Each transaction's date becomes the later of its posted date and its cleared
  date (when set). The register and balance assertions already used the cleared date when there was one (never earlier
  than the posted date), so every register order, balance and assertion status is unchanged. Only reports and budget
  actuals move, for transactions that cleared later than they were posted, and only when that crosses a month.
- **The ledger's schema goes from 6 to 7.** An older app refuses a migrated file as "from a newer version", so P16.1
  ships in a release before anyone opens the file with it on a second computer.
- **Every task** updates its help pages, tooltips and requirements (the FRs it names), and the status section below.

**P16.1 One date in the ledger, with its migration**
- Covers: FR-LED-1, FR-STO-7, FR-BUD-16.
- Steps:
  - change-log payload migration `0007_one_date.ts`, frozen like 0004: in log (HLC) order it tracks each live
    transaction's posted and cleared dates, and rewrites every `create-transaction` and `update-transaction` payload
    to carry `date` (the later of the two) in place of `postDate` and `clearedDate`. An update writes `date` only when
    the later date changes; a `null` cleared date returns to the posted date; a delete forgets the transaction and a
    later create (undo) starts it again. All rows are re-encrypted and updated in one transaction, so a failure leaves
    the log as it was. Registered as version 7 in `runMigrations.ts`;
  - the domain: `Transaction` has `date` in place of `postDate` and `clearedDate`; the patch schema, the posted-before-
    cleared rule, `transactionDate()` and compensation's clearable `clearedDate` go;
  - the materialized store (rebuilt on open): `transactions.date` in place of `post_date` and `cleared_date`, an index
    on it; the register, balance assertion and report queries read it; the `cleared` filter goes from
    `filterTransactions` and `IReportQrySvc`;
  - the sample generator, `scripts/samples/bigLedger.ts` and the test fixtures (`test/fixtures/reports/reportLedger.ts`)
    write one date; the sample goldens stay the same, since the samples never set a cleared date later than the posted
    date (check, and record any that move).
- Done when: `bun run check` passes; migration unit tests cover a create with only a posted date, a create with a
  later cleared date, a patch that sets a cleared date, a patch that sets it to `null`, a patch that moves the posted
  date past the cleared date, an old action whose cleared date is earlier than its posted date (the store's clamp: the
  posted date wins), a delete then a re-create, a patch that leaves the later date alone (its date fields dropped, no
  `date`), and a migrated payload left alone on a second run; a whole-log test replays a ledger before and after the
  migration and finds the same register order, balances and assertion statuses; the owner's file migrates (after the
  usual backup and confirmation, FR-STO-7) with its balances and assertion statuses unchanged.

**P16.2 Import with one date**
- Covers: FR-IMP-2, FR-IMP-4.
- Steps:
  - OFX and CSV parsing give one date, the bank's (`DTPOSTED`, the CSV's date column). The CSV mapping's
    "transaction date" column goes; a saved mapping that names one opens without it;
  - duplicate detection on one date: the same amount within three days as now, and a check whose number matches an
    entered transaction's code within 90 days;
  - a confirmed duplicate whose date differs from the bank's is moved to the bank's date (one `update-transaction`
    each, undoable with the import). The preview shows "Moves from Dec 28 to Jan 4" on the row, with **Keep my date**.
- Done when: unit tests for parsing (with and without `DTUSER`), the check-number match and the move; an e2e test
  imports a statement whose check was entered before it cleared, and the statement's balance assertion passes.

**P16.3 One date in the app**
- Covers: RPT-LED-11, RPT-LED-18, FR-LED-3.
- Steps:
  - the transaction editor loses its Cleared field; the date's tooltip says it's the date on the statement;
  - transaction search loses the Cleared filter and its CSV column; a saved view or link with `cleared` opens without it;
  - the review queue loses "Not cleared after N days" and its setting, and Home's review count drops them;
  - help pages, tooltips and the glossary lose "cleared"; the requirements' remaining mentions are checked.
- Done when: `bun run check` and `bun run e2e` pass; no `clearedDate`, `cleared_date` or "cleared" filter remains outside
  the frozen migrations and history; the owner's review queue no longer lists old transactions as not cleared.

---

## P17 — Annuities

Goal: an annuity is modeled whether it's still growing or already paying (D: OQ-RET-7, OQ-RET-8, OQ-RET-9). A
non-qualified deferred annuity gets a role and an account kind of its own (FR-RET-10, FR-TAX-14); an Annuity income
account can name the account that pays for it, so the plan moves the money out when payments start and nothing is
counted twice (FR-RET-11); and a linked annuity can carry a choice, keep the account or annuitize, compared on the
Console as pension choices are (FR-RET-12).

- **Builds on P15.6 and P15.12.** Payout facts stay role attributes of the Annuity income account
  (`src/engine/model/incomeFromLedger.ts`); the choice reuses the pension choice's schema, engine variants and
  Console card (`src/ledger/pensions/choice.ts`, `src/engine/recommend/pension.ts`, `PensionChoiceEditor`).
- **Older builds.** A new role id and new role attributes are refused by an older app (the role schema is an enum),
  and the plan schema goes from 11 to 12 where the plan's account union gains the new kind. Each task that adds one
  ships in a release before the file is opened on a second computer, as P16.1 did. No change-log migration is
  needed: nothing already in the log changes meaning.
- **Rules are data.** The 59½ age, the 10% additional tax and the gains-first rule live in `data/rules` with their
  sources (IRC §72(e) and §72(q), IRS Pub. 575 and Pub. 939), and their tests cite them.
- **Every task** updates its help pages (`setup-accounts`, `setup-income`, `setup-investment-accounts`,
  `retiring-console`), tooltips, the glossary (deferred annuity, annuitize, exclusion ratio, investment in the
  contract), the requirements it names, and the status section below.

**P17.1 The deferred annuity account**
- Covers: FR-ROLE-4, FR-RET-10 (growth and the account; withdrawals in P17.2).
- Steps:
  - role `deferred-annuity` in `src/ledger/roles/catalog.ts`: Asset, investments section, many; attributes owner
    (a person, not joint: a contract has one owner), `basis` (investment in the contract, money, required for the plan)
    and `fee` (a yearly rate, optional); hints "annuity", "deferred annuity", "variable annuity"; the role map suggests
    it for accounts so named, and the Annuity income role's hint no longer catches an asset account;
  - engine: account type `deferred_annuity` in `src/schema/model.ts` (owner, balance, `basis`, return spec, fee), its
    `EngineAccountType`, and `engineAccountFor` (`src/engine/model/fromLedger.ts`); a planned one (no ledger account)
    in the plan's account union, with the plan schema at 12;
  - simulation: it grows at the scenario's returns less its fee each month, with no tax and no RMD; it passes to the
    surviving spouse at the first death and to heirs at the second, like a taxable account but keeping its basis (no
    step-up); the after-tax estate counts its value less the heirs' tax on its gain at the rate used for traditional
    accounts (`src/engine/recommend/metrics.ts`);
  - Setup › Accounts in the plan lists it with its basis and fee, overridable in a scenario like other linked accounts;
    the role's missing basis marks the account and the Role map (`src/app/pages/setup/factMarks.ts`);
  - balance sheet and net worth already read it as an asset; check the reports' investment groupings
    (`src/ledger/reports/finance.ts`) put it with investments.
- Done when: `bun run check` passes; unit tests: the role's attribute validation, `engineAccountFor`, a year's growth
  less fee with no tax, the survivor and heir hand-off keeping basis, and the after-tax estate's heir tax on the gain;
  an e2e test adds a Deferred annuity account with a basis and sees it in Accounts in the plan and in the Console's
  balance fan by account; the sample goldens are unchanged.

**P17.2 Withdrawals and taxes**
- Covers: FR-RET-10 (withdrawals), FR-TAX-14.
- Steps:
  - rule data `data/rules/annuities.json` (or the federal table): the 59½ age, the 10% additional tax, the gains-first
    rule's effective date, with `sourceUrl`s;
  - `src/engine/accounts/deferredAnnuity.ts`: a withdrawal of X from value V with remaining basis B is taxable
    min(X, max(0, V − B)), and the rest lowers B; the taxable part is ordinary income, adds the 10% tax before 59½
    (by the owner's age, also for the survivor's own age once inherited by a spouse; death distributions to heirs are
    exempt), and is net investment income;
  - the withdrawal strategies: a new bucket `deferred_annuity` in `AccountType` and the shortfall order, after
    taxable and before traditional by default; bracket-fill fills its gains as ordinary income in the same pass as
    traditional withdrawals, and draws basis-only money (gains used up) like cash; `customOrder` accepts it;
  - taxes: federal (`src/engine/tax/federal.ts`) adds the taxable part to ordinary income and NIIT's base and the
    additional tax to the year's tax; the state interface passes it as annuity income, and SC's treatment is checked
    against SC DOR guidance with a cited test (`src/engine/tax/state/sc.ts`);
  - Explain (`src/engine/explain/explain.ts`) shows a year's annuity withdrawal split into gain and basis, and the
    additional tax when there is one.
- Done when: unit tests cite their sources: gains first, then basis; the additional tax at 59 and not at 60; NIIT on
  the taxable part above the threshold; a withdrawal after the gains are used up is tax-free; the withdrawal order with
  the new bucket in each strategy; a worked example in `docs/` (a $200,000 contract with $120,000 basis, withdrawn
  $20,000 a year from 62) matches a hand calculation; the sample goldens are unchanged.

**P17.3 Annuitizing an account**
- Covers: FR-RET-11, FR-ROLE-10.
- Steps:
  - Annuity role attributes: `fundedBy` (a link to a deferred annuity, traditional IRA, traditional employer plan, SEP
    IRA or traditional solo 401(k) account, optional), `amountUsed` (money, optional: empty is the whole balance) and
    `quotePremium` (money, optional); tooltips say where each comes from on an annuity quote;
  - facts (`annuityFacts`): a linked annuity's `qualified` follows the linked account's role, and a non-qualified
    one's basis is the linked account's, in the share taken; an annuity whose own "Bought with after-tax money" or
    basis disagrees with its link is a role-map problem with the fix named;
  - engine (`src/schema/model.ts` `Annuity`, `src/engine/cashflow/annuities.ts`, `src/engine/sim/path.ts`): an annuity
    with a funding account takes the amount used (or what's there) out of that account in the month of its first
    payment, before that month's withdrawals; with a quote's premium the monthly payment is scaled by the amount taken
    over the premium (recorded on the path so the detail strip and Explain can show it); the amount taken from a
    traditional account leaves its RMD base from the next year and isn't a distribution; the taxed share of a
    non-qualified annuity's payments uses the exclusion ratio until the carried basis is recovered;
  - Setup › Other income shows a linked annuity's funding account, amount used and quote's premium, each overridable
    in a scenario (`AnnuityOverride`), and says "Paid for by Fidelity annuity (the whole balance)" under the name;
    Setup › Accounts in the plan notes on the funding account when its money leaves;
  - the detail strip and Explain show the month the money moves and the payment it buys.
- Done when: unit tests: the money moves once, in the first payment's month; the scaled payment with and without a
  quote's premium; a balance short of the amount used; the RMD base after an IRA annuitizes; the non-qualified
  annuity's carried basis and exclusion; the role-map problem for a mismatch; an e2e test links an Annuity income
  account to a Deferred annuity account and sees the account's balance drop to zero and income start in the same
  year on Results, with no double count in net worth; the sample goldens are unchanged.

**P17.4 Annuity decisions**
- Covers: FR-RET-12, FR-RET-7.
- Steps:
  - the choice schema (`src/ledger/pensions/choice.ts`, `PensionOptionE`): a `keep` option, allowed only on a linked
    annuity; an `annuity` option gains an optional `quotePremium`; a pension can't offer `keep`, a linked annuity can't
    offer `lump-sum`; the attribute (`kind: 'pension-choice'`, labeled "Pending choice") is added to the Annuity role;
  - engine variants (`withOption`, `src/engine/recommend/pension.ts`, renamed to cover annuities): `keep` leaves the
    account invested and drops the annuity; an annuitize option is the linked annuity with that option's facts;
    `pendingChoices` lists annuity choices beside pension choices, and the Console runs each on the same paths at the
    recommended claiming date;
  - Explain: the options' success and after-tax estate, what the survivor keeps, and the age at which the payments
    received pass the amount used (the break-even age), or that they don't within the plan;
  - the Console's choice card and Setup › Other income's `PensionChoiceEditor` take annuity choices: **Choose keep**
    removes the choice and the payout facts (the link stays, so a later choice can be added); choosing an annuitize
    option writes its facts and drops the choice; both are undoable ledger changes.
- Done when: unit tests for the schema rules, each variant, the break-even age and the write-back; an e2e test gives a
  linked annuity a keep option and a single-life option, sees the Console recommend one with its reasons, chooses it,
  and sees the account's attributes change; the sample goldens are unchanged.

**P17.5 A sample with an annuity, and the release check**
- Covers: FR-RET-10 to FR-RET-12, NFR-TEST-8.
- Steps:
  - one sample household gets a non-qualified deferred annuity with a pending choice (Chris and Pat, near retirement,
    in `src/samples/generate.ts`); its goldens are regenerated and the change in its results recorded in the status;
  - `docs/release-check.md` gains the annuity checks (add one, link it, choose); a "Plan an annuity" how-to page
    (`src/help/how-to/`) walks the three cases: payments already known, a deferred annuity drawn as needed, and one to
    annuitize, with when to use each role;
  - the release notes describe the change when it ships.
- Done when: `bun run check:all` passes; the sample opens with the annuity in Accounts in the plan, its choice on the
  Console, and help linked from both pages.

## P18 — Sharing a file between two computers

Goal: two people use one `.plens` file from their own Windows laptops through a OneDrive folder (D: OQ-STO-8). One
computer edits at a time and the other follows read-only; an idle editor hands the file over, the other computer
takes it automatically when its user is active, and a save never overwrites changes made elsewhere
(FR-STO-11 to FR-STO-16, NFR-TEST-20).

- **Builds on P1's file handling.** The open-by marker (`OpenBy` in `src/store/ledger/ledgerFile.ts`, written by
  `setOpenBy`, refreshed by the heartbeat in `src/app/files/plensFile.ts`) becomes the lease. The read-only mode a
  second tab uses (`attachReader`, `openReadOnly`) is reused for the other computer, with the file on disk as its
  source instead of the BroadcastChannel. Autosave (`src/store/file/autosave.ts`) gains a check before each write.
- **The rules are pure.** The lease's decisions (hold, follow, hand over, take over, refuse a save) live in
  `src/store/file/lease.ts` with no DOM and no clock of their own, so they're unit tested with a fake clock and a
  fake shared file that delivers writes late (NFR-TEST-20). `plensFile.ts` wires them to timers, input and the file.
- **Only the file coordinates.** No server, no network calls, no new permissions beyond the folder grant in P18.5.
  The lease is in the file's metadata, readable before the password, so a read-only computer can show who is
  editing before unlocking.
- **Older builds.** An older build reads the lease as an open-by marker (it has the same `deviceId` and `at`) and
  only warns, as today. Both computers must run a build with P18 before sharing; the how-to and the release notes
  say so. No schema or change-log migration is needed.
- **Timings** are settings with defaults (heartbeat 2 min, stale after 10 min unchanged, follow check every 20 s,
  idle hand-off 15 min, takeover settle 60 s) and URL overrides for tests, as `?autosaveMs=` is.
- **Every task** updates its help (`files`, the status bar, a how-to in P18.5), the requirements it names, and the
  status section below.

**P18.1 The lease**
- Covers: FR-STO-11, FR-STO-16 (settings), NFR-TEST-20 (the lease's unit tests).
- Steps:
  - `Lease` in `ledgerFile.ts`, replacing `OpenBy`: `deviceId`, `deviceName`, `beat` (a counter), `at`, `activeAt`,
    `released`, and an optional `request` (`{deviceId, deviceName, at}`); `readLease`/`writeLease` in the `open_by`
    metadata row (old markers read as a held lease with `beat` 0); `inspect` returns it; writing it leaves the
    content version alone;
  - `src/store/file/lease.ts`: `observe(lease, now)` tracks when the counter last changed by the observer's clock;
    `status(...)` → `mine | held | released | stale`; `decide(...)` for the writer (keep, hand over, refuse the
    save) and the follower (follow, take over, ask);
  - an activity tracker in the app (keyboard, pointer, touch, and the window becoming visible), its last time read
    by the heartbeat;
  - settings: the idle time (5 to 120 minutes, or never), automatic takeover, and the device name (exists).
- Done when: unit tests cover each status and decision, a stale lease judged by an observer whose clock is hours off,
  and old markers; the app behaves as before apart from the lease's new fields.

**P18.2 Read-only on the other computer**
- Covers: FR-STO-12, FR-STO-4.
- Steps:
  - opening a file: a lease held by another device, current and not released, opens read-only (`openReadOnly`)
    instead of the "other device" warning, which is removed;
  - `FileFollower` (`src/store/file/follow.ts`): every 20 s, the file's modified time and size, then on a change its
    metadata (content version and lease); a content change reloads the snapshot (`reload`), a lease change updates
    the banner; the route, scroll and selection stay where they are;
  - the banner and status bar: "Read-only: <device> is editing, active N minutes ago", with **Ask to edit** and
    **Take over now** (wired in P18.3);
  - the e2e harness: `installFsaMock` gains a shared mode in which the disk lives in the test process
    (`exposeBinding`), so two browser contexts, two devices, open one file; a `syncDelayMs` delays what one context
    sees of the other's writes.
- Done when: an e2e test opens the file on device A, then on device B read-only with the banner, edits on A, and
  sees B update within the follow interval; B's edits are refused.

**P18.3 Idle hand-off and taking over**
- Covers: FR-STO-13, FR-STO-14.
- Steps:
  - the writer: no input for the idle time → save, mark the lease released, become a follower with a banner ("You
    were idle, so the file is free for others; it's yours again when you're back"); closing the file or the app saves
    and releases; any input on a released computer takes the file back when no one else has;
  - the follower: when its user is active and the lease is released or stale, it takes over automatically (unless
    the setting is off), with a notice;
  - takeover: reload from disk, write this device's lease, stay read-only for the settle time, read again; edit only
    if the lease is still this device's, otherwise stay read-only and say who has it;
  - **Ask to edit**: writes the request; the writer, at its next heartbeat or check, hands over at once if idle 2
    minutes or more, else asks its user (a dialog with Hand over and Keep editing) and hands over if unanswered in 2
    minutes; the request is cleared either way, with a notice on the asking computer;
  - **Take over now**: a confirmation naming the device and its last activity, then the takeover above;
  - unapplied what-ifs and undo history stay on the computer that made them; a hand-off says so if any are open.
- Done when: unit tests cover hand-off, automatic takeover, a request answered and unanswered, and two computers
  taking over at once (one wins, the other stays read-only); the e2e test runs A idle → B takes over → A follows →
  A asks → B hands over.

**P18.4 Checked saves**
- Covers: FR-STO-15, FR-STO-3.
- Steps:
  - every write to the file (`Autosaver`'s save, close, hidden, heartbeat) first reads the file's metadata; it writes
    only if the content version is the one it last wrote or read and the lease is its own;
  - otherwise: no write, the app becomes read-only following the file, the unsaved changes stay in the working copy,
    and a dialog offers **Save my changes as a copy…** (`pickPlensToSave`, suggested name
    `<name> (<device> <date>).plens`);
  - on the next open on that computer, a working copy ahead of the file is offered as after a crash (exists), with
    wording for this case.
- Done when: unit tests and the e2e test cover a writer that sleeps through a takeover and then tries to save: the
  save is refused, nothing on disk changes, and its changes are saved as a copy.

**P18.5 Conflict copies, help and the release check**
- Covers: FR-STO-16, NFR-TEST-20.
- Steps:
  - **Watch this folder**: a one-time folder grant (directory handle in IndexedDB, as the backup folder's), offered
    when a file is first opened with a lease from another device; on open and at each follow check, the folder is
    scanned for conflict copies of the file (OneDrive, Google Drive and Syncthing name patterns, matched against the
    file's name and confirmed by its file id) with a warning that lists each and offers **Open read-only** or **Move
    to the backup folder**;
  - the how-to "Share a file between two computers" (`src/help/how-to/`): OneDrive setup ("Always keep on this
    device" on the folder, both laptops updated, the same password, each laptop's device name), what each banner
    means, and what to do with a conflict copy; the files help and glossary (lease, hand-off);
  - `docs/release-check.md`: the two-laptop checks, done by hand on two real computers with OneDrive (open on both,
    edit, idle hand-off, takeover, a laptop put to sleep mid-edit, a conflict copy made by editing both offline);
  - the release notes when it ships.
- Done when: `bun run check:all` passes; the manual two-laptop check in the release check is done and recorded.

**P18.6 Waiting for the sync service after waking**
- Covers: FR-STO-15.
- Why: a writer that wakes after the other computer took the file sees the file as it left it until the sync service
  catches up (seconds to minutes after the network comes back). Its checked save compares the disk with its own last
  write, finds them the same, and saves over the takeover; the sync service then makes a conflict copy.
- Steps:
  - the writer notes the time at each of its own checks (the 20-second check, the heartbeat, a save, the app becoming
    visible); a gap of `wakeMs` (2 minutes) means it woke;
  - after waking, its saves wait until the file on disk is no longer its own last write, or for `wakeHoldMs`
    (1 minute), then go through the usual check (P18.4); edits aren't blocked;
  - both timings are URL-overridable like the others.
- Done when: unit tests cover the rules; an e2e test wakes a writer (Playwright's clock) while the other computer's
  takeover is still on its way through a slow sync, and the writer sets its change aside without writing the file.

---

## P19 — Accounts in the plan follow the ledger

Goal: a role change in the ledger reaches every scenario at once (FR-LED-5). Two things stopped it. A scenario's
entry for a ledger account kept the type and owner it had when it was stored, so an IRA changed to a deferred
annuity stayed an IRA in the plan. And a scenario could be limited to the accounts it listed
(`ledgerAccounts: 'linked'`, set for plans converted from ssmodel), so an account given a retirement role later
never joined; nothing on the page showed or changed it.

- **Every task** updates its help pages, tooltips, the requirements it names, and the status section below.
- **Results don't change at the upgrade.** P19.2 changes the stored plan (schema 13): each scenario that took only
  its listed accounts gets an entry marking every other account in a modeled role as left out, so its results are
  the same until the user includes them. The eight samples' results are unchanged (they never used 'linked').

**P19.1 The account's kind follows its role**
- Covers: FR-LED-5.
- Steps:
  - `planAccountRows` (`src/engine/model/fromLedger.ts`): a linked entry takes its type and owner (and an inherited
    IRA's original owner's dates and class, a 529's beneficiary) from the account's role every time. When the type
    differs from the stored entry's, the row is rebuilt from the role with the entry's return and fee, and says
    `roleChanged: { from }`; a role the plan no longer models drops the row, as a removed account does;
  - Accounts in the plan notes each changed account ("its role changed in the ledger: was Traditional IRA") with
    **Save in its new kind**, which stores the entry as the row shows it; any edit to the row does the same.
- Done when: unit tests cover a type change, an owner change and a role the plan no longer models; an e2e test
  changes an account's role from Traditional IRA to Deferred annuity and sees it on Accounts in the plan.

**P19.2 Leave out of the plan, and no fixed lists**
- Covers: FR-LED-5.
- Steps:
  - plan accounts gain `included` (as debts, properties, income and saving from pay have); a left-out account is
    shown on Accounts in the plan, marked, and isn't in the engine's accounts; **Leave out of the plan** and
    **Include in the plan** per account;
  - `ledgerAccounts` goes from the schema (schema 13) and from every row builder (accounts, debts, real estate,
    annuities, income streams, saving from pay);
  - the upgrade from schema 12 reads the ledger again (the store worker's `planGet` passes the ledger's facts, as
    P15.2's migrations did): for each scenario with 'linked', every ledger account that would now join, of each
    kind, gets an entry with `included: false`. The app saves the upgraded plan and lists what was left out, by
    scenario, in a notice;
  - help: Accounts in the plan, and the release notes when it ships.
- Done when: unit tests of the upgrade for each kind with a ledger fixture (a 'linked' scenario's results are the
  same before and after); an e2e test leaves an account out and includes it again; the samples' goldens are
  unchanged.

## P20 — Calculator

Goal: a calculator on every page, as Checquery had (`docs/calculator.md`): a line that drops down below the section
tabs for working out an amount, and copies the answer to paste into a field. Amount fields already evaluate
expressions (`src/lib/calculator.ts`, FR-UI-31); this uses the same evaluator.

- **Every task** updates its help pages, tooltips, the requirements it names, and the status section below.

**P20.1 The calculator line**
- Covers: FR-UI-38.
- Steps:
  - a calculator button in the header, left of the settings gear, opens the calculator line and closes it again
    (pressed while open); the line sits below the header and banners, above the page, and stays as pages change;
  - one long expression field (focused when the line opens; placeholder "2*300.45 + 567.12"), an answer box at the
    right showing the result or the evaluator's message after a short pause (Enter at once), **Copy to clipboard**,
    which copies the answer and closes the line, and a close button (Escape does the same);
  - the answer to the cent where that is exact enough (more places only when the result has them), with thousands
    separators shown; the copy has no separators, so it pastes into any field;
  - help: a how-to, **Work out an amount**, and the release notes when it ships.
- Done when: unit tests format answers and errors; an e2e test opens the line, types an expression, sees the
  answer, copies it and finds the line closed, and opens and closes it with the button, the X and Escape.

---

## After the first release

- **States**, one task each with rule data, tests and a worked example: NC, GA, FL, NY, VA, PA, then others as users
  need them (D: OQ-TAX-3).
- **Later reports:** RPT-LED-20 recurring charges, RPT-LED-21 unusual transactions, RPT-BUD-11 budget history,
  RPT-RET-2 joint claiming map.
- **Rental depreciation** and its recapture on sale, and a rental loss against other income (passive activity rules,
  IRS Pub. 925), for other real estate (P15.5, Q21 in `docs/unification.md`).
- **Deferred decisions:** the American Opportunity credit next (D: OQ-TAX-1); the 529-to-Roth rollover
  (D: OQ-BLD-6); budget pattern detection (D: OQ-BUD-13); a read-only SQL page (D: OQ-RPT-2); money-weighted
  returns (D: OQ-RPT-8); optional stewardship content (D: OQ-PRD-4).

---

## Risks and mitigations

| Risk | Mitigation |
|---|---|
| SQLite WASM, OPFS or browser scrypt too slow for the real file | P0 gate before any porting; snapshotting the materialized store; scrypt in WASM |
| Data loss from autosave, crashes or a second device | OPFS working copy and crash recovery; rolling and daily backups; the single-writer lock; the writer's lease and checked saves across computers (P18); storage e2e tests [NFR-TEST-14, NFR-TEST-20] |
| A sync service delivers the file late or makes conflict copies (P18) | Staleness judged by the observer's clock; a settle wait before editing after a takeover; checked saves that set changes aside rather than overwrite; conflict copies detected and warned of; a direct OneDrive backend with conditional writes held in reserve (D: OQ-STO-8) |
| Converting the `.checquery` file is harder than expected | Generic roles at conversion, real roles later in the role map; fallback to export plus import (D: OQ-STO-7) |
| Generalizing ssmodel's engine breaks the current household | Golden continuity at every P5 task [NFR-TEST-8]; the reference engine |
| Monte Carlo too slow over 70-year horizons and joint claiming | P5.9 and P8.7 measurements; deterministic prefilters [NFR-SIM-4]; 500-path previews; Rust/WASM as the last resort [NFR-ARCH-6] |
| Wrong tax rules (self-employment, credits, limits, new states) | Rule data with sources and cited tests [NFR-TEST-11]; worked examples per area |
| Everything-in-one-release scope for one developer | Household uses each milestone as it lands; parallel milestones (P4 ∥ P5); "after the first release" list for anything that can wait |
| Chromium file APIs change | Desktop Chromium only (D5); the FSA mock in e2e catches regressions |
| Real data leaking into git | `private/` git-ignored; samples and fixtures generated from seeds; diagnostics never include household data |

---

## Implementation status (2026-12-08)

- **P0 done** (P0.1–P0.4). Gate: continue as planned; see `docs/benchmarks.md`. Confirmed on the real household file:
  it decrypts, replays and matches Checquery's balances, and opens in about 0.4 s.
  Findings carried into P1: use the opfs-sahpool VFS; the second window (P1.8) can't share the working copy's
  pool.
- **P1 done** (P1.1–P1.9). The P1 exit holds: a `.plens` file can be created, encrypted, edited through the store
  worker, autosaved, recovered, backed up and reopened in Chromium with no server. Edits go through the store worker
  directly (`?e2e` exposes its client) until the ledger pages arrive in P2. The file commands live in a temporary
  File › ProvisionLens file (preview) submenu, and the file settings in a dialog, until the P2 shell. Where the
  build differs from the plan:
  - P1.2: `src/store/driver` has no `prepare`. The WASM driver caches prepared statements per SQL string instead.
    Browser-only code is tested in a second Playwright project (`test/browser`, its own Vite dev server).
  - P1.3: the encryption codecs are asynchronous (Web Crypto), so change-log reads are async iterators. The meta table
    keeps Checquery's name, `_checquery_meta`. Origins are a device/user name; Checquery's IP address is optional.
  - P1.4: migration 0004 rewrites payloads, so it needs the key. It runs from `ActionLog.open`
    (`runAllMigrations`), and `runMigrations` runs only the schema migrations.
  - P1.6: commands carry no `origId`; the worker stamps the session's origin.
  - P1.7: a `content_version` counter in the meta table, bumped by every change, detects a working copy newer than
    the file.
  - P1.8: each file's working copy is its own opfs-sahpool pool, paused when closed. Two tabs can edit two different
    files, and a second tab on the same file gets an in-memory snapshot from the editing tab. The device heartbeat
    is an `open_by` meta value: written at open and every 5 minutes, cleared on close, and warning when under
    15 minutes old.
  - P1.9: a random data key encrypts the payloads, and the password key and the recovery key each wrap it.
    Checquery's files keep their scrypt key as the data key, wrapped on the first password change. The recovery key
    is 24 BIP39 words (`@scure/bip39`).
- **P2 done** (P2.1–P2.9). The household's one `.checquery` file was converted to `.plens` in the app (File ›
  Convert a Checquery file…) on 2026-11-24, so Checquery is no longer needed. The real-file conversion check
  (`spike/checquery/convertParity.ts`, see `spike/README.md`) passed: the converted statements match Checquery's for
  every year-end since 2000, every calendar year and today. Where the build differs from the plan:
  - P2.1: the File menu keeps the retirement model's household YAML commands until P6. Retiring Years still edits
    that YAML file. The app uses its own hash history, because TanStack's appends the page's query string to the
    route's search params.
  - P2.3: the store session enforces the ledger's structural rules for every client: same-type parents, no
    category cycles, unique names among siblings and among vendors, no deleting anything in use, and live
    references. Checquery checked these in its pages.
  - P2.4: the register uses TanStack Table directly, not ssmodel's spreadsheet DataGrid, whose cell model doesn't
    fit split entries. Splits are entered as signed allocations of the register's amount, so the plain view shows
    no debits or credits. Patches can now clear a transaction's cleared date or vendor (`null`).
  - P2.5: balance checks (balance assertions) are on asset and liability registers only, one per account and date.
  - P2.7: undo and redo cite FR-LED-11 (an earlier note here wrongly said the requirements don't define it).
    Undoing a delete re-creates the item with the same id, which the materialized store restores. The accounting
    view changes the register's labels; split lines stay signed allocations.
  - P2.9: the converter writes a new file with its own id, ProvisionLens's key scheme and a new recovery key. It
    copies every action with its original timestamp and leaves the original untouched.
- **P3 done** (P3.1–P3.9), except the exit steps that need you: give every account in the household's file a role
  (Setup › Role map suggests them from names and categories; the converted accounts start with their type's
  generic role), fill in the facts it asks for, and import this month's statements (Past › Import). Help pages for
  the new pages (Role map, Paychecks, Import) come with the help system in P10, like P2's; every input has a
  tooltip. Where the build differs from the plan:
  - P3.1: each account type's generic role is its default. For income that's a new "Other income" role, because the
    catalog's "other taxable" and "other non-taxable" income roles carry a tax meaning. Attribute specs drive the
    attribute schema, the account editor and the role map. Rates are stored as fractions, amounts as cents. Owners
    are Person 1, Person 2 or joint; child-owned roles (529, custodial, child's Roth IRA) name the child in text
    until dependents exist (P6). Validation assumes two adults and SC's income tax until the household document
    (P6) says otherwise.
  - P3.2: migration 0005 rewrites every account's creation with its type's generic role (Net Worth's fixed role),
    and the store session writes roles explicitly from then on. Links to accounts that don't exist are refused;
    links that a role change makes incompatible are kept and reported in the role map. An account that another
    account links to, including from a paycheck template, can't be deleted.
  - P3.3: a missing required role is fixed by giving it to an existing account of the right type; new accounts are
    added in Accounts and categories.
  - P3.4: the charts aren't offered in the app yet; onboarding (P10) will choose one for a new file.
  - P3.5: a paycheck template is a role attribute of its wages account (FR-ROLE-5), not an entity of its own, so it
    is saved, undone and exported with the account. Setup › Paychecks edits templates and enters paychecks.
    Revaluations are "Revalue…" on the registers of asset roles that grow (investments and property).
  - P3.6: saved CSV mappings are kept in this browser's settings until the planning document (P6) gives them a
    place in the file. The store gained a batch command: a sequence of creates that is written whole or not at all
    (the change log and the materialized store roll back together), and undone as one step. Rows that can't be
    categorized go to fallback accounts the user picks, flagged for review.
  - P3.7: import rules live on vendors ("Matches in bank files"): a rule maps text to a vendor and so to its
    default account. Vendors' `matchPatterns` and transactions' `importId` (P3.8) are optional fields that older
    builds ignore on replay, so they don't change the file's schema version.
  - P3.8: OFX and QFX files are recognized by content and need no mapping; the FITID is kept as the transaction's
    `importId`.
  - P3.9: export and import are on Accounts and categories. Categories with the same name in the same place are
    reused; accounts and vendors whose names are taken are errors.

- **P4 done** (P4.1–P4.7). Every Base ledger report (RPT-LED-1 to RPT-LED-19) is in Past, on one report template,
  and renders in under 500 ms on a generated 10-year, 30,000-transaction household (`docs/benchmarks.md`). Help
  pages for the report pages come with the help system in P10, like P2's and P3's; every input has a tooltip.
  Where the build differs from the plan:
  - P4.1: reports read the store through a read-only `reports` service in the store protocol
    (`src/store/materialized/reports/`): totals grouped by account (and vendor) over date ranges, plus filtered
    transactions; rows are built in `src/ledger/reports/`. Drill-down opens Past › Transaction search, a filtered
    register whose total matches the amount drilled into. Saved views are kept in this browser's settings, per file,
    until the planning document (P6) gives them a place in the file (D: OQ-RPT-3). The budget comparison
    (FR-RPT-2) comes with the budget (P7), and comparisons with a baseline or scenario with the projected reports.
    A chart's table equivalent is the table below it on the report template.
  - P4.2: a statement shows either its period and a comparison, or multi-period columns (each month of a year, or
    the last 3, 5 or 10 years). This year runs to today, so it's compared with earlier years to the same date.
  - P4.3: balance history is by posted date, as the balance sheet is; its balance checks are compared with the
    register (by transaction date), as the Balance checks page does. Spending can also be grouped by role, planning
    group or vendor.
  - P4.4: the review queue counts a balance check as stale when an account's latest one is more than 45 days old.
    Home shows net worth and the review count as its first dashboard tiles (FR-UI-34). Giving counts as deductible
    when its role is in the giving planning group with an itemized-deduction tax meaning.
  - P4.5: saving is the money that went into asset accounts and "principal paid" the net paydown of every liability
    (cards included), so together they equal net income; revaluations and opening balances are left out. After-tax
    income is gross income less income and payroll taxes. Payoff progress is measured against each liability's
    highest month-end balance in the span (roles have no original-amount fact); interest per loan comes from the
    interest accounts linked to it.
  - P4.6: investment change covers investment and property roles; an entry against Net Worth on an account's first
    date is an opening balance, the rest market change. The money-weighted return (XIRR) is still to come
    (D: OQ-RPT-8). The Sankey is Recharts' own.
  - P4.7: the speed check builds the household's file with bun (`scripts/samples/bigLedgerFile.ts`) and opens it in
    the app, since entering 30,000 transactions through the app takes many minutes. Right after a file opens, the
    store worker is still writing the working copy, and a report asked for in that second waits about 1 s for it.
- **P5 done** (P5.1–P5.9). The engine runs for one or two adults, each claiming or not yet claiming, filing jointly,
  single or as head of household, before and after a death; the full fixture's golden results are unchanged (and the
  schema version 3 fixture migrates to identical results). Where the build differs from the plan:
  - P5.1: schema version 4 (Person 1 and an optional Person 2, each with a Social Security status). A one-adult
    household has a placeholder Person 2 who dies before the base date, so its random draws match a two-adult
    household's. The minimal fixture's golden results changed: its Person 1 has no earnings record and now gets a
    spousal benefit on Person 2's record, which the old model left out (the reference engine has the same rule).
  - P5.2: qualifying surviving spouse status is not modeled: a survivor with a dependent child files as head of
    household after the year of death. SC has no verified head-of-household SCIAD yet; single amounts are used.
  - P5.3: SC's dependent exemption is not modeled (unverified under Act 110).
  - P5.4: states without income tax (AK, FL, NV, NH, SD, TN, TX, WY) are supported alongside SC; others are refused by
    the schema with an explanation. Rows report `stateTax` and the year's `state` (renamed from `scTax`).
  - P5.5: the working-years items (401(k) and Section 125 deductions, student loan interest, SE health insurance,
    QBI, SC's 529 deduction) are inputs to the tax functions that the engine doesn't fill yet: they come with Building
    Years' wages, businesses and accounts (P8). The student loan phase-out is verified for 2025 and projected after.
  - P5.6: personal property tax is entered in the household YAML file; Setup has no grid for it yet.
  - P5.7: a claim key is a claiming month for one searched person and encodes both months for two, so results with
    one searched person are unchanged. Two searched people: all quarterly pairs run on the deterministic path, the
    best 20 (plus both at FRA) go to Monte Carlo; the claim-age curve shows the best pair for each of the first
    person's months.
  - P5.8: only the premium tax credit was new; the Trustees cut default, several inheritances and annuity-model
    pensions were already in place.
  - P5.9: the long-horizon targets are met on one thread (`docs/benchmarks.md`).
- **P6 done** (P6.1–P6.4), except the exit step that needs you: import the household's YAML into its `.plens` file
  (File › Import household YAML into this file…) and confirm the account matches; the Console then gives the same
  recommendation as the YAML file (checked in `test/e2e/planInFile.e2e.ts` on the full fixture). Where the build
  differs from the plan:
  - P6.1: the plan document is the household schema's JSON (schema version 4), encrypted with the file's codec and
    re-encoded when encryption is turned on or off. Plan edits aren't in the ledger's undo history; Retiring Years
    keeps its own undo, as before.
  - P6.2: plan accounts and expense lines carry optional `ledgerAcctId` links; balances stay as entered, so results
    are unchanged. One-time expenses stay expense lines until goals exist (P9, FR-GOAL-40).
  - P6.3: a linked account takes the ledger's balance only with `balanceFrom: 'ledger'`; otherwise the entered balance
    is an override. A scenario's `ledgerAccounts` is 'all' (every account in a modeled role, the default) or 'linked'
    (only the accounts it lists, as an imported plan does). Balances are computed balances at the end of the day
    before the base date. Real property roles stay with each scenario's home model; inherited IRAs need their
    original owner's dates in the account's facts to be modeled.
  - P6.4: a household YAML file can still be opened, and Retiring Years edits it while it's open (for examples and
    fixtures). Setup's Accounts panel lists the plan's own entries (assumptions, overrides, planned accounts); the
    ledger's accounts joined in show in the results.
- **P7 done** (P7.1–P7.9), except the exit steps that need you: start this year's budget (This Year, from the last
  12 months' actuals or a template), make it active, and start next year's draft from its forecast (Next Year). To
  feed the plan, turn on Setup › Expenses › "Take expenses from the budget" in a scenario. Help pages for the
  budget pages come with the help system in P10; every input has a tooltip. Where the build differs from the plan:
  - P7.1: two entities, budgets and budget lines. A budget holds its original version (a snapshot of its lines when
    it became active), its own seasonal profiles and the cash-flow settings, so profiles belong to a budget and are
    carried forward with it rather than shared across years. Migration 0006 rebuilds the actions table to widen its
    action-type CHECK constraint. A payload migration now counts as applied on an empty log (a new file). A budget
    with lines can't be deleted, and a closed budget's lines can't change.
  - P7.2: weekend shifting moves an occurrence by its posted date, so a January 1 payment made early counts in the
    year before, as its actual will.
  - P7.3: interest goes to the expense account whose role links to the loan; a loan without one budgets principal
    only. Percentage lines count only account lines toward their base (a category line's accounts may have
    different roles).
  - P7.4: rows follow the category tree; a category rollup is below the grid (the full summary is P7.8's report).
  - P7.5: "from actuals" uses the last 12 complete months, not the calendar year, so next year can start before
    this year ends. Asset and liability accounts are left out of it (their movements are mostly transfers).
  - P7.6: plain lines on one account share its entries by their budgets; unbudgeted accounts are income and expense
    accounts only. The year to date counts budgeted amounts through today.
  - P7.7: earmarks and rollover run within the budget year; overspending isn't rolled over.
  - P7.8: spending pace is by month through the year (not by day within a month).
  - P7.9: only spending feeds the plan; the plan keeps modeling taxes, healthcare, personal property taxes and the
    home's costs, and income stays with its own model until Building Years (P8). Goal-linked saving lines
    (FR-BUD-24) wait for goals (P9).
- **P8 done** (P8.1–P8.7), except the exit step that needs you: in the household's file, enter each adult's pay,
  retirement month and saving from pay (now Setup › Work), the debts (Debts) and the saving order
  (Saving), with the scenario taking its expenses from next year's budget (P7.9). The plan then runs from the budget
  through both retirements in one simulation. Help pages for the Building Years pages come with the help system
  (P10). Where the build differs from the plan:
  - P8.1: the work model belongs to each scenario (Scenario.work), so a job change or a gap is a scenario choice.
    Wages are projected with the expected inflation, deterministic within a scenario like ssmodel's earnings rows,
    and replace those rows when pay is entered. The 2026 limits were entered from IRS Notice 2025-67 and Rev. Proc.
    2025-19; confirm them against the published notices (see `data/rules/irs/limits.json`).
  - P8.2: the mortgage keeps ssmodel's closed form unless it has extra principal, lump sums or refinances; then it
    follows its own month-by-month schedule. Refinance closing costs are paid in cash that month.
  - P8.3: Roth IRA eligibility uses last year's MAGI. Saving lands before the year's returns (half a year's growth).
  - P8.4: the Building Years logic (saving from pay, the waterfall, the shortfall order) applies only to wages and
    business income from the work model; projected earnings entered as rows keep ssmodel's behavior, so the golden
    results are unchanged. A traditional IRA in the waterfall is treated as deductible. The goal steps (pledges,
    must-have and nice-to-have goals) pass everything on until goals exist (P9). The emergency fund is months of the
    year's spending (budget essentials come with goals' emergency-fund kind, FR-GOAL-2).
  - P8.5: business health insurance premiums are deducted, but the premiums themselves stay in the healthcare costs.
    The safe-harbor suggestion uses last year's federal withholding and estimated payments from the ledger as last
    year's tax, and this year's estimated AGI for the 110% test.
  - P8.6: "when retirement becomes affordable" (FR-BLD-5) needs a searched retirement date (FR-RET-8) and is left for
    later; the Console shows the outcome at the planned dates. Goal levers come with goals (P9).
  - P8.7: the working years are differential-tested piece by piece (wages, contributions, loans, the waterfall); the
    reference engine's yearly path still models retirement only.
- **P9 done** (P9.1–P9.13), except the exit step that needs you: open Goals in the household's file and choose
  "Convert to goals" if it offers the plan's one-time expenses (a YAML import now converts them itself), then add the
  household's goals. Every goal kind is available, and the goals sit on one timeline with their probabilities. Help
  pages for the Goals pages and the new Building Years pages (Debt payoff, Rent vs. buy, Earliest retirement, Saving
  and limits) come with the help system (P10); every input has a tooltip. Where the build differs from the plan:
  - P9.1: goals live in each scenario. A goal's reserve is money set aside in its funding account, kept out of the
    withdrawal strategy and released only in a shortfall. While anyone works, the waterfall saves toward it at its
    step. A need beyond the reserve is added to the year's spending, so in a working year it comes from pay (or
    savings in a short year) rather than competing at a waterfall step. "What it takes" plans as if the fund only
    keeps up with inflation, so it leaves most paths fully funded. Goal levers (amount, year, a fixed contribution)
    are in the Console for the first eight goals.
  - P9.2: a goal saved for in its own fund counts as fully funded when the reserve pays its needs (within 1%);
    otherwise when the path pays it in full. On track is 80% or more, at risk 50% or more. The Goals pages run their
    own Monte Carlo detail at the Console's claiming date (full retirement age before the Console runs).
  - P9.4: the emergency fund goal sets the waterfall's emergency steps (at their place in the order, not the goal's
    priority). Out-of-state tuition and room and board are unverified estimates, as is SC's conformity to the
    $20,000 K–12 cap (see `docs/rule-data.md`). Ledger accounts in the 529 role now join the plan as 529 plans.
  - P9.5: the quick rent vs. buy comparison has no taxes; the full comparison (the generated pair of scenarios)
    does. A purchased home's carrying costs are shares of the price in today's dollars, indexed by inflation.
  - P9.6: a debt-free goal's status uses the plan's payoff strategy over its loans with the mortgage in the same book,
    so freed payments roll into the mortgage there, unlike the simulation's.
  - P9.7: vehicle loans and home equity loans are generated debts that start at their purchase month.
  - P9.9: the financial independence target discounts at the savings' balance-weighted expected real return. The
    earliest retirement search keeps the other adult's planned date; success means no savings shortfall and every
    must-have goal paid. Phased retirement scales pay; saving from pay continues at the same rates on the lower pay.
  - P9.10: gift bunching moves only the deduction: the bunched year deducts the block's gifts at that year's prices.
    A legacy goal's soft target doesn't count toward the must-haves; a hard floor counts as a failure.
  - P9.11: a child's own account grows at a fixed expected return (no random draw).
  - P9.12: converted goals add their cost where an expense line's would be, ahead of housing, so the full fixture's
    deterministic and Monte Carlo goldens match exactly (besides the goals' own outcomes).
  - P9.13: the whole-life charts draw recorded amounts as recorded (nominal); projections follow the real/nominal
    setting. Recorded spending is the ledger's expense total, not split by planning group.
- **P10 done** (P10.1–P10.6). Someone new can try a sample, set up a file with the guided setup, and find help on
  every page (F1). Where the build differs from the plan:
  - P10.1: the samples are generated in the browser from their seeds for today's date (src/samples), so "this year"
    is always current without shipping files; `scripts/samples/samples.ts` writes them as .plens files. Each sample
    has about three years of history (not two to three). Ledger amounts use approximate withholding rates. The
    sample tests allow IRMAA warnings decades out (an outcome, not a data problem). Their e2e coverage of the main
    pages came with P10.2.
  - P10.2: a sample lives only in this browser's working copy (no file, no autosave); "Save a copy…" makes it the
    open file.
  - P10.3: the wizard starts the budget for the plan's first year (next year), which is the one the plan reads.
  - P10.4: the goals tile uses the last goals run, or the plan's mean path before one; retirement readiness uses the
    last Console run. Empty states cover the ledger reports, Goals and the planning pages; other pages already
    explained themselves (Next Year's start-a-budget, This Year's, registers' new row).
  - P10.5: help pages are Markdown rendered by a small built-in renderer; the reference pages (glossary, goal kinds,
    roles, reports, rule tables) are generated from the app's catalogs. Glossary terms are marked throughout help
    and in a few places in the app. The axe accessibility half of NFR-TEST-18 is left for P11.
  - P10.6: diagnostics scrub error messages of names, file names, amounts, dates and numbers; there's no support
    address in the app yet (the About page says to email the developer).
- **P11 done** (P11.1–P11.5; hosting 2026-12-08). The first release, 26.12.08, is live at provisionlens.emmenwood.com.
  The gaps for the owner to agree as known issues are in `docs/release-check.md`. Where the build differs from the plan:
  - P11.1: the brand is in-house (D: OQ-UI-11): a lens mark, the wordmark and the tagline. The PNG icons are
    rendered from the SVGs by `scripts/icons.ts`.
  - P11.2: axe (WCAG 2.1 A/AA) runs on every page in both themes, with sample S2 open. Chart SVGs are excluded,
    though their tooltips are checked. Keyboard reach is checked two ways: no visible control is out of the tab
    order (roving groups aside), and the main workflows are run by keyboard alone.
  - P11.3: the first-run disclaimer, `docs/releasing.md` and the yearly checklist are done. Hosting followed on
    2026-12-07 (below).
  - P11.4: the package and docs are renamed. The GitHub repository rename and archiving Checquery are the owner's
    to do; CI's check under the new name waits for that.
  - P11.5: the household's YAML plan was checked with the current engine. Its `.plens` file needs the owner's
    review (gap 5). Inheritances are now off until turned on at any age (FR-RET-5).
- **P11.3 hosting done** (2026-12-07, Workers 2026-12-08). The app is a Cloudflare Worker with static assets at
  provisionlens.emmenwood.com, behind Cloudflare Access (D: OQ-PRD-2). The owner's setup guide is
  `docs/cloudflare-setup.md`.
  - Workers rather than Pages, which Cloudflare has superseded for static sites. `wrangler.jsonc` names the Worker
    and its assets (`dist/`), and turns off the `workers.dev` and preview addresses; the custom domain and Access are
    set in the dashboard.
  - A subdomain rather than a path under emmenwood.com: each private app gets its own Worker, deploys from its own
    repo without overwriting the others, and has its own browser storage. The app is still built for `/`.
  - `public/_headers` sets the security and caching headers.
  - `.github/workflows/deploy.yml` runs `wrangler deploy` on `v*` tags, or by hand, after `bun run check`. Wrangler
    is pinned at 4.151.3 or later: older versions fail after the upload with a Worker-scoped token. The secrets are
    `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID`.
  - For Access: the manifest is fetched with credentials, and when an update check gets a redirect (the sign-in has
    expired) the app offers **Sign in**, which loads `?signin` past the service worker's offline copy.
  - The version is the build's date and time, `YY.MM.DD.HH.MM` in US Eastern time (`src/lib/buildVersion.ts`,
    2026-12-08), replacing `package.json`'s semantic version; release notes are headed by release date.
  - Done when met on 2026-12-08: the tag `v26.12.08` deployed from CI, and an installed app picked it up through the
    reload prompt and showed what's new.
- **After P11: one kind of file** (2026-12-02). The household's Checquery file and its ssmodel YAML plan are both in
  its `.plens` file, so the app now handles only `.plens` files:
  - removed: File › Convert a Checquery file… (FR-MIG-1), Import household YAML into this file… and Export plan as
    YAML… (FR-MIG-2, FR-STO-9), and the household YAML file commands (New household…, Open…, Save, Save as…, Close,
    recent households), with their dialogs, the converter and the store worker's `convertChecquery`;
  - the File menu is New file…, Open file…, Open recent, Save a copy…, File settings… and Close file. Ctrl+O, Ctrl+Alt+N
    and Ctrl+Shift+S are open, new and save a copy; Ctrl+S saves now;
  - Retiring Years and the other planning pages edit only the file's plan; the status bar shows the file alone;
  - e2e tests put fixture plans (YAML) into a new `.plens` file (`openPlan` in `test/e2e/plensHelpers.ts`). The
    Checquery fixture stays for the change log's format migrations and the ledger parity tests.
- **P12 done** (P12.1–P12.6, 2026-12-02). Setup is one tab: Household, Accounting, Building, Retiring and File
  items in a grouped list, each with its own route, with the scenario tabs on top. Building Years and Retiring Years
  keep their Consoles and reports. Account and vendor details save when you leave them. Where the build differs from
  `docs/setup-consolidation.md`:
  - P12.2: Ctrl+Z also undoes ledger changes on Role map and Paychecks, which edit the ledger.
  - P12.2: an item that doesn't apply yet (Health care before 50, Inheritances until turned on) keeps its title above
    the one-line note.
  - P12.2: "Living expenses" on the Console checklist now counts expenses taken from the budget; before, every
    sample's Console said facts were missing. With the Consoles rendering, axe found and P12.2–P12.3 fixed a note
    inside the goal outlook's definition list and the dimmed panels' contrast mid-run (now `aria-busy`).
  - P12.6: the audit is a test (`setup.e2e.ts`, "every item of the old Setup screens is reachable"). The field labels
    before and after match except the four panel titles meant to go. On a narrow screen the Setup list sits above the
    item, and the Role box no longer overflows the account details. Accounts and categories' own tree-and-details
    split is still cramped at phone width, as before.
  - After P12: no "shared" badges in the Setup list; each plan item's title ends "(all scenarios)" or "(this
    scenario)" instead, and Social Security counts as all scenarios apart from its Trust fund.
- **P13 done** (P13.1–P13.5, 2026-12-04). Building Years › Results and Retiring Years › Results each show their own
  phase, with the hand-off year in both, marked. Building Years has 26 new columns, its own tiles and a Limits used
  tab. Where the build differs from `docs/results-by-phase.md`:
  - P13.2: "Saved from pay" is **Your contributions**. The engine's `contributions` field counts what the household
    puts into retirement accounts, the HSA and goals from pay *and* from the surplus, so the label says what it holds.
    Total saved's breakdown is your contributions, the employer's, and the emergency fund and taxable investing.
  - P13.2: the surplus columns include the employer's match on the waterfall's extra deferrals, as RPT-BLD-3 does.
  - P13.2: all-zero columns are hidden on both pages; the Columns menu (Building Years only) keeps its hidden groups
    in the display settings.
  - P13.4: tax saved by pre-tax saving re-evaluates the year's federal and state tax with the traditional saving added
    back, in recorded rows only (Monte Carlo paths don't pay for it). The QBI amount and 529 state deductions are left
    as they were. Retirement readiness uses FR-GOAL-20's need (each retired year's net spending, discounted at the
    savings' expected real return), now shared with `fiAnalysis`.
  - P13.4: new year-row fields are only on plans with a work model, so ssmodel's goldens are unchanged.
- **P14 done** (P14.1–P14.5, 2026-12-04). Every table uses one of three styles: report, compact report and entry
  (`src/app/components/table/`). Where the build differs from `docs/table-styles.md`:
  - P14.2: `ReportTable` always has a heading row, so a single-period statement now shows "Account" and its period
    too. The registers list and the Past overview's primary accounts gained heading rows ("Account", "Balance").
  - P14.4: with monospace gone, `DataGrid` right-aligns number columns (headings and edits too). The register's
    headings have tooltips. The Setup tooltip check (`tips.e2e.ts`) skips an icon column's screen-reader label.
  - P14.5: the audit (`tableStyles.e2e.ts`) found five blank headings, now named: "Account" (budget vs. actual, the
    budget summary, draft vs. last year), "Tax" (estimated tax) and "Floor" (This Year's cash flow). Contrast in
    both themes stays with `a11y.e2e.ts`. The summary tiles' figures (`<dd>`, not tables) are still monospace.
- **P15 in progress** (from 2026-12-09). Unifying ledger and plan (D: OQ-ROLE-11), from `docs/unification.md`. Its
  questions Q1–Q25 are answered (2026-12-08 and 2026-12-09).
  - **P15.1 done** (2026-12-09). Setup says Accounts in the plan, Other income (pensions and annuities, other
    income) and Spending (needs and wants); the planning groups and levers say needs and wants, and the needs and
    wants expense roles are "Essential living (needs)" and "Discretionary (wants)"; Results' Expenses column is
    Spending. The glossary gains needs, wants, override and planned account, and keeps the old terms as "Now
    called…" pointers. `LedgerValue` (`src/app/components/LedgerValue.tsx`) shows a ledger value with its account
    and date, an override in this scenario, or a warning when the ledger lacks it. Where the build differs from the
    task:
    - Accounts in the plan now has three parts: the ledger's accounts (from `planAccountRows`, so accounts the
      scenario doesn't store yet show too; their type and owner come from the role and aren't edited here), their
      starting balances as `LedgerValue`s, and planned accounts and planned inherited IRAs. Before, the page showed
      only the scenario's stored entries, so a ledger-linked account showed a balance of $0. Editing a ledger
      account's assumptions stores an entry for it; its balance is stored only when overridden.
    - **Save to the account** is in the component but unused: a balance is transactions, not a role attribute. Its
      first use is P15.3's loan facts.
    - Ledger reports keep "Expenses" and "Income" for account types; only the plan's terms changed.
    - DataGrid: a read-only cell's muted text is dropped while the cell is selected, for contrast (axe).
  - **P15.2 done** (2026-12-09). The owner's file passed
    `planCheck` with no differences (2026-12-09); the notes and overrides are still to be settled in the app. The stored plan is
    `PlanDocument` (schema 5) and the engine's input `EngineHousehold` (`src/schema/model.ts`), frozen at schema 4
    (`ENGINE_SCHEMA_VERSION`), which the YAML reader stops at, so engine fixtures and goldens are unchanged.
    `LedgerFacts` (`src/engine/model/ledgerFacts.ts`) is built by one pure function from the store worker
    (`loadLedgerFacts`), the app (`src/state/ledgerFacts.ts`) or a test. `assemblePlan`
    (`src/engine/model/assemble.ts`) replaced `planWithLedger`, `planWithBudget` and `makeBudgetLink`. A linked
    account stores only `override.balance`. The v4→v5 migration reads the ledger: the balance of an account with
    `balanceFrom: 'entered'` becomes an override unless it equals the ledger's, and an account linked to a ledger
    account that's gone keeps its balance as an override and gets a note. The store worker's `planGet` loads the
    facts only when the plan needs migrating, and without them the read stops with a `PlanDocumentError`. The eight
    samples migrate from v4 to their generated plans with identical year tables (`test/schema/migrateLedger.test.ts`),
    and their goldens are unchanged through `assemblePlan`. `scripts/planCheck.ts` compares before and after in
    memory. Where the build differs from the task:
    - The app builds the facts once, in the shell (`useLedgerFactsSync`), and shares them, so every view sees the
      same facts. Engine views wait for them: before, they briefly ran on the plan without the ledger's balances.
    - The pre-P15.2 join is kept as `legacyAssembleV4` (`src/engine/model/legacyAssemble.ts`), the "before" for
      `planCheck` and the migration tests. Each later migrating task adds its own version's join there. It goes in
      P15.13.
    - `planCheck` needs the file before the app has upgraded it: opening the file in the new version migrates the
      plan and saves it right away. Run it first, or on a backup from before.
    - The type split showed two places that read the stored plan where they needed the assembled one, now fixed. A
      goal's "Funded from" showed stored balances ($0 for a linked account), and the Console's "At least one account"
      check counted only the scenario's stored entries; both now use `planAccountRows`.
  - **P15.3 done** (2026-12-09). The owner's file passed
    `planCheck` (2026-12-09); the notes and overrides are still to be settled in the app. The stored plan is schema 6. Every account in a loan role is a plan debt
    (`src/engine/model/debtsFromLedger.ts`): balance from the ledger the day before the base date, rate and payment
    from the role. A linked entry stores only `override` (balance with its month, rate, payment, kind), `included`,
    refinances, forgiveness, and the mortgage's extra principal and lump sums. Planned debts keep their facts. The
    home's mortgage is the first included debt of kind `mortgage` when the scenario has a home; `assembleDebts` puts it
    in `home.mortgage`, so the engine's input is unchanged. The v5→v6 migration matches each debt and the home's
    mortgage to a loan account by `ledgerAcctId`, then by kind and the closest balance (within $1,000 or 20%), keeps
    differing facts as overrides, leaves unmatched debts planned, and adds a loan account the plan didn't model with
    `included: false`, each with a note. `legacyAssembleV5` is the "before" for version 5. Debts lists the loan
    accounts (balance, rate and payment as `LedgerValue`s, with **Save to the account** for rate and payment), then
    planned debts; Home shows its mortgage's payoff and links to Debts. Reports and goals read the assembled
    scenario. Where the build differs from the task:
    - The samples didn't budget their loan payments, so the budget and the plan couldn't agree on them. The generator
      now adds a loan-payment line per loan, and the agreement is tested for every sample
      (`test/engine/model/debtsFromLedger.test.ts`).
    - That exposed a double count: the budget's interest on student and other loans became plan spending while the
      plan's debts also paid it. From schema 6, `toPlan` leaves loan interest out (`debtsFromLoans`; a mortgage's
      only while the home models it). `planCheck` keeps the old treatment in its "before", so a file that budgets
      such interest shows a difference there, which is the fix. The migration tests opt the reference into the new
      treatment to isolate the migration.
    - The generator gave its debts' balances the month before the ledger's (November for a December 31 balance), so
      the plan ran one payment too many. They now come from the ledger: four samples' estates move by $2,000–4,000
      (goldens updated, with two more budget lines each).
    - The credit-card role got an optional `payment` (Q2); a card without both is paid in full and left out quietly.
  - **P15.4 done** (2026-12-09). The owner's file passed
    `planCheck` (2026-12-09); the notes and overrides are still to be settled in the app. The stored plan is schema 7. A scenario's home links to the `primary-home` account
    (`src/engine/model/homeFromLedger.ts`): its value is the account's balance the day before the base date, its basis
    the account's `costBasis`, and with spending from the budget, its costs come from the budget's ongoing lines on
    property tax, insurance, upkeep and HOA roles (`homeCosts` in `toPlan.ts`). The scenario keeps appreciation, the
    sale plan, replacement-cost cuts, entered costs (for spending that isn't from the budget) and `override` (value,
    basis, each cost). Without the account the home is planned, with its own value and basis. The v6→v7 migration
    links each scenario's home, keeps a differing value, basis or budget cost as an override, and notes a ledger home
    that a scenario doesn't have. `legacyAssembleV6` is the "before" for version 6. Home shows value and basis as
    `LedgerValue`s (Save to the account for the basis) and the budget's costs as overridable values. Where the build
    differs from the task:
    - The engine has three home costs, so HOA dues count as upkeep (and fall by the upkeep cut after downsizing).
    - Only ongoing home lines are the home's costs; one-time and every-N-years ones (a new roof) and lines ending in
      year 1 stay spending. Before, a home left every home-role line out, so a file with such lines shows a difference
      in `planCheck`, which is the fix.
    - Property tax on other real estate (a `property-tax` account linked to another property) still counts toward the
      home; P15.5 gives it to its property.
    - Samples: the home account gets its cost basis and an upkeep account with a yearly budget line (1% of the value),
      so the budget carries every home cost. The plan's entered costs were this year's while year 1's budget is next
      year's, 3% higher, so six samples' estates fall 0.3–0.6% (goldens updated, with one more account and two more
      budget lines). With the 3% taken out, the estates match the old goldens.
  - **P15.5 done** (2026-12-09). Each `other-real-estate` account is a property in the plan
    (`src/engine/model/realEstateFromLedger.ts`): value from its balance, basis from its `costBasis`, and with spending
    from the budget, its property tax, other costs and rent from the budget's ongoing lines linked to it
    (`propertyFlows` in `toPlan.ts`). A new `rental-income` role links to its property, and home insurance, HOA dues
    and upkeep gained an optional `property` link (unlinked, they're the home's); property tax already had one. The
    ledger facts carry each account's property (`BudgetFacts.propertyOf`), and linked lines leave spending and the
    home's costs. The scenario stores `realEstate` entries (appreciation, sale, `proceedsTo`, `included`, overrides)
    and planned properties; with no entry, an account joins with the defaults unless the scenario takes only linked
    accounts. The engine appends each as a property after the others, so no other random draw moves: carrying costs
    rise with inflation, rent is taxed less its costs and floored at zero (IRS Pub. 527, Q21), an unrented
    property's tax is itemized, and a sale's gain is figured from the basis with no exclusion (Pub. 544, 523) and its
    proceeds go to the chosen account. Results count it in "Home + real estate". Tests:
    `test/engine/sim/realEstate.test.ts` (appreciation, costs, rental tax, sale) and
    `test/engine/model/realEstateFromLedger.test.ts` (S5). Where the build differs from the task:
    - S5 (Sam and Riley) gained a rental condo with its rent, tax and insurance in the ledger and budget; its golden
      moves (net worth and estate up, four accounts, 107 transactions and six budget lines more).
    - No schema version: `realEstate` defaults to empty, and nothing stored moves. A file whose ledger has other real
      estate now shows it in results.
    - A property left out of a scenario has its linked costs counted as spending. Before P15.5, with a home, every
      housing-role line was dropped, a rental's too; the sample migration test skips the year-table check for S5.
    - Correction to P15.4: the home's costs grow with inflation (the engine's `price`), as they always have, not with
      the home's value; the help, UI text and requirements said otherwise and now don't.
  - **P15.6 done** (2026-12-09). The `pension` and `annuity` roles gained the
    payout facts (monthly payment, first payment, COLA, survivor share, after-tax purchase, exclusion ratio, basis)
    and the other-income roles a stream's (owner, yearly amount, start, end, indexing); all start empty, so the ledger
    needs no migration. Each account with a monthly payment and first payment is a plan annuity, and each other-income
    account with a yearly amount a stream taxed by its role (`src/engine/model/incomeFromLedger.ts`); a scenario
    overrides any fact, leaves one out, or plans income with no account. Setup › Other income shows linked income as
    `LedgerValue`s and fields with the account's value or the scenario's, **Save to the account** for one figure or all,
    and "Received $X from Jan to Dec; the plan expects $Y" once payments start. Schema 8: migration step 7 links each
    annuity and stream by owner and label (then the only unmatched one for an owner the account names; a stream only to
    an account of the same tax), keeps each figure the account lacks as an override (defaults it has no need of
    aren't), leaves planned what doesn't match, and leaves out an account that would join on its own, so results don't
    move; `legacyAssembleV7` is planCheck's "before". Tests: `test/engine/model/incomeFromLedger.test.ts` (assembly,
    expected payments, the migration, and that saving every override to the accounts leaves the income unchanged),
    and a v7 case in the sample migration test. Where the build differs from the task:
    - Samples aren't identical: S8's plan never had June's pension, which was only in the ledger. Its account now has
      the facts, so the plan counts it: S8's estate rises from $1,820,000 to $3,102,000, and with the pension left out
      it's $1,820,000 again. No other sample changed.
    - "Received" covers the twelve months before the base date, so before the base date arrives it's a partial year;
      the page names the months.
  - **P15.7 done** (2026-12-09). Paycheck templates gained a frequency (weekly,
    every two weeks, twice a month, monthly; Paychecks has it). An adult's pay is their templates' gross pay times
    paychecks a year, and saving from pay is the templates' lines to retirement and HSA accounts as a share of gross
    (the account's contribution rate when it has one), its Roth share from the account's role
    (`src/engine/model/payFromLedger.ts`). A scenario sets its own pay or overrides a share, Roth share or amount; the
    match stays entered, checked against the template's employer lines. Planned saving (an IRA) keeps its own facts.
    **Work and pay** replaces Work and Projected earnings, whose year table is its advanced view; the old route
    redirects. Schema 9: migration step 8 drops a salary equal to the templates' (keeping one that differs), links
    saving into an account a template line goes to (a differing share, amount or Roth share stays as an override),
    and leaves out a template line the plan didn't have; `legacyAssembleV8` is planCheck's "before". The engine's
    input didn't change: contributions find their account by the linked ledger id too. Tests:
    `test/engine/model/payFromLedger.test.ts` (salary and shares, frequency from the budget, overrides, every
    sample's PIA unchanged year by year, and a share that outgrows the 402(g) limit stopping there with the warning),
    a v8 case in the sample migration test, and `test/e2e/workAndPay.e2e.ts` (a template edit moves the plan's
    salary). Where the build differs from the task:
    - No ledger migration fills the frequency: the ledger's migrations are schema steps, and writing attributes on
      open would add change-log entries the owner didn't make. A template without one takes the budget's line for the
      job when the plan reads it, the same default, and Paychecks saves it when the template is next saved.
    - The samples' jobs gained templates (twice a month), so their salaries now come from gross per paycheck in cents
      times 24: up to a few cents off the definition's (52,000.08 for 52,000). Goldens and Social Security records
      are unchanged. A batch of ledger commands may now include patches after creates, since a template refers to the
      401(k), which refers to its job.
    - The engine computed the "above this year's limit" warning but dropped it. Year rows now carry it and the plan's
      warnings name the first year (an info item), which the done-when needed.
    - The Console's levers, Retirement date and the home checklist read pay from the assembled scenario (or the
      templates), since a stored salary is empty when it comes from the paychecks.
  - **P15.8 done** (2026-12-09). A goal can save **from the budget**: the year-1
    budget's lines into its funding accounts, as a yearly amount (`src/engine/model/goalsFromLedger.ts`), shown on the
    goal as a `LedgerValue` ("Per year", from the budget) that a scenario may override, and on the goal list. An
    **earmark** can be linked to a goal: its balance at the base date is the goal's starting point (the engine's new
    `setAside` caps the reserve taken from the funding account), and its line is the goal's saving, not spending or a
    home cost. The goal page and list show this year's actual saving (the funding accounts' balance change since
    January 1, and the earmark's set-aside) beside the plan's. Starting a year's budget offers each goal that spends
    that year as a one-time line linked to it (`goalId` on budget lines, `src/engine/goals/budgetOffer.ts`); the plan
    counts such a line as the goal's spending, and it doesn't roll forward. A goal with **Every** and no end repeats
    for life (the engine already did; the tips say so). Schema 10: migration step 9 turns every one-time expense item
    into a goal by convert.ts's rules, and a goal whose fixed saving equals the budget's lines into its account saves
    from the budget (one that differs keeps its own, with a note); the Goals page's convert offer and the Expenses
    grid's one-time column are gone, and the stored plan refuses one-time items. `legacyAssembleV9` is planCheck's
    "before". Tests: `test/engine/model/goalsFromLedger.test.ts` (the same $4,800 in the budget and the plan, a split
    between goals, the earmark's balance and line, a goal's line left out of spending, this year's saving),
    `test/engine/goals/budgetOffer.test.ts`, v10 cases in the sample migration test (results unchanged), a
    roll-forward case, and `test/e2e/goalsBudget.e2e.ts`. Where the build differs from the task:
    - The migration converts one-time expense items only. convert.ts's rule for a planned home sale (a downsizing goal
      that presents the sale plan) isn't applied: the sale plan stays on Home, which models it the same way, and a
      downsizing goal can still use it.
    - With spending from the budget, the entered items weren't in the plan, so the goals made from them are out of the
      plan too (each can be turned on in Goals); otherwise results would move.
    - A budget line now has an optional `goalId` (the ledger's own field and a store column; the materialized store is
      rebuilt on open, so no ledger migration). The ledger's facts gained this year's flows and each earmark's balance
      at the base date, from the base date's year's budget; an earmark on a vendor-only line isn't counted.
    - A funding account can be any of the ledger's accounts, not only one the scenario stores; goals find it by its
      ledger id, as saving from pay does (P15.7). Linking an earmark to a goal with no funding account picks the first
      cash account, where the earmark's money sits.
    - Several goals saving from the budget into one account split its lines evenly; a goal that saves its own amount
      doesn't take a share. Budget lines to LIABILITY accounts aren't a goal's: debts and their payments already come
      from the loan accounts (P15.3).
    - "Saved this year" is the funding accounts' balance change, so an investment account's gains count; the page
      says so.
  - **P15.9 done** (2026-12-10). The stored plan gains **spending changes** (`spendingChanges` on a scenario, schema
    unchanged at 10 since the field is optional): each targets a planning group (needs, wants, housing, giving, other)
    or one budget expense account, and is an amount a year in today's dollars, indexed (the target's indexing by
    default), or a percent of the target's spending while it runs, with a start and an optional end.
    `assemblePlan` applies them on top of the budget's groups for years 1 and 2 (`src/engine/budget/spending.ts`):
    an amount is a new expense item; a percent splits the items it covers at its start and end and scales the middle;
    an account a change targets gets items of its own instead of sharing the group's (`splitAccounts` in `toPlan.ts`).
    Survivor scaling by group (Q19) and the needs and wants levers are as the budget's items already had them. A change
    on what the plan models itself (a tax, healthcare, a home or property cost, a goal's earmark) is left out and
    reported with why (`ignoredChanges`). Nothing migrates yet, and the changes only count in a scenario that takes its
    spending from the budget; no UI yet (P15.10). Tests: `test/engine/budget/spending.test.ts` (a base plus six
    changes gives the hand-written items, and the engine's years match a hand-written entered plan; changes left out;
    the schema's rules). Samples unchanged (no sample has changes). Where the build differs from the task:
    - An amount may be negative, so the engine can get a negative expense item; the engine's arithmetic is linear,
      and P15.10's Spending page will warn when a cut is larger than its group.
    - Changes apply in order of start: a percent scales the base and the changes that started before it, not later
      ones.
    - The needs lever scales every group but wants (housing, giving and other included), as it did for the budget's
      items; changing that would move the Console's lever results.
    - Q20's per-group override (for entered expenses) is left to P15.10's migration, which needs it.
  - **P15.10 done** (2026-12-10). Schema 11: `expensesFrom` and the entered lists
    are gone. A scenario's spending is the budget's planning groups for years 1 and 2, with `expenses.override` (a
    group's own yearly amount, today's dollars, indexed with inflation from January of the base year) and its spending
    changes; spending changes gained `perPerson` and `deductible`, so an entered line keeps its settings. Migration step
    10 (`src/schema/enteredSpending.ts`, shared with the e2e helpers): with spending from the budget, the unused entered
    lines become spending changes turned off; with entered spending, a line that ran all along (from the base year, no
    end, inflation, its group's survivor rule, no deduction) joins its group's amount, any other line becomes a change
    on its group (by its account's role when that's on the same lever, else needs or wants), and every group the budget
    has is set ($0 when the lines had none). The notes list each group's amount beside the budget's. With entered
    spending the home's and other real estate's costs were entered too, so a cost that differs from the budget's
    becomes an override. **Spending** (Setup) shows each group as a `LedgerValue` (the budget's year-1 figure, or the
    scenario's), what's modeled elsewhere, the changes in a grid and on a timeline, and points to Next Year's budget
    without one. The house goal's rent line names one of the engine's spending lines (a change's label, or a group);
    rent vs. buy reads the assembled scenario. `legacyAssembleV10` (the v9 join with spending as it was) is planCheck's
    "before". Tests: v11 cases in the sample migration test (S5 with a home and rental: entered lines with dates,
    nominal and deductible lines, an off line; and unused lines with spending from the budget; year tables identical),
    group overrides and no budget in `test/engine/budget/spending.test.ts`, and the Setup e2e tests. Where the build
    differs from the task:
    - Q20 said each group keeps its entered total. A line with its own dates, growth, survivor rule or deduction can't be
      part of a group total without moving results, so it's a spending change on its group; only lines that ran all
      along are the total.
    - Every group the budget has gets an amount, $0 where the entered plan had nothing in it; debt interest is one of
      those groups (a mortgage's interest is spending while the scenario has no home).
    - Unused entered lines (spending from the budget) are kept as changes turned off rather than deleted.
    - A change made by the migration targets its group, not the line's account, so a change on a home-cost account
      isn't left out.
    - The group amount is a scenario override, shown with `LedgerValue`, so its reset button says "Use the ledger's",
      as everywhere else.
  - **P15.11 done** (2026-12-10). Setup's list is facts, then assumptions (U9): **Household** (Family, Accounts and
    categories, Role map, Vendors, Paychecks; the Accounting group is gone), **Building Years** (Work and pay, Saving,
    Debts), **Retiring Years** (Earnings history, Social Security, Accounts in the plan, Home, Other income,
    Inheritances, Spending, Health care, Assumptions, Strategy), File. Home's **Getting started** checklist is in four
    steps, the order of work (Q1): the ledger (accounts with roles, balances, an import, and now paycheck templates),
    the budget, goals, retirement; only the first step with something left links its tasks, and later ones say
    they're after it. Onboarding ends with a **Retirement** step that lists retirement's facts and their pages. Setup's
    red marks follow the facts (`src/app/pages/setup/factMarks.ts`): a role problem marks the Role map and the plan
    page that reads the account (a loan Debts, a pension Other income, a home or rental Home, an investment account
    Accounts in the plan, a job Paychecks and Work and pay), and a job without a template marks Work and pay. Work and
    pay with no template and no pay, and Home with no home account and no home, say where the fact is entered, with a
    link, instead of offering inputs. Tests: `test/app/checklist.test.ts` (the steps, in order), `test/app/factMarks.test.ts`,
    and the Setup, Home and onboarding e2e tests. Where the build differs from the task:
    - Home isn't folded into Accounts in the plan: it still has the appreciation, the sale plan (with downsizing),
      other real estate and its cost overrides, so it stays its own item, in Retiring Years beside the accounts.
    - Earnings history, which U9's list didn't name, stays in Retiring Years before Social Security.
    - Onboarding still asks each adult's yearly pay and plans with it until a paycheck template exists: the household
      questions come before the accounts, and a template needs the paycheck's deductions. Work and pay shows that pay
      as this scenario's, with a pointer to Paychecks.
    - A plan with a planned home (no account) keeps it, with its inputs; only a plan with neither gets the pointer.
  - **P15.12 done** (2026-12-10). A pension account's `choice` attribute (`src/ledger/pensions/choice.ts`) holds two to
    eight options, a lump sum (amount, date) or an annuity (monthly, first payment, survivor share), in cents, and
    `chosen` once a lump sum is chosen. Assembly makes such a pension a `PensionChoice` in the engine's
    `income.choices` (not an annuity), its first option picked; `prepare` turns the picked option into an annuity or
    a rollover, and gives every choice that offers a lump sum its rollover IRA whichever option is picked, so the
    account list and random draws are the same for each option. The path deposits a rollover if either spouse is
    alive. `src/engine/recommend/pension.ts` builds each option's variant (`withOption`), picks one with the claiming
    objective (`recommendOption`) and writes Explain (`explainOption`: the others' medians and success, what the
    survivor keeps, the break-even month of each annuity against the lump sum). The Console runner runs each option at
    the recommended claiming date with the full path count; the card's **Choose** writes the option to the account
    (`attrsChoosing`: an annuity's payout replaces the choice; a lump sum is marked chosen). Setup › Other income edits
    the options. S6's Chris has a pending choice (single life, joint and 50% and 100% survivor, lump sum); the S6
    golden changed (one more account; the estate, with single life assumed). Tests:
    `test/engine/recommend/pension.test.ts` (each option's cash flows, survivor effects, same accounts, the
    recommendation, break-even, Explain), `test/engine/model/incomeFromLedger.test.ts` (assembly, write-back),
    `test/samples/samples.test.ts` (S6's recommendation), `test/e2e/pension.e2e.ts`. Where the build differs from the
    task:
    - Options are compared at the recommended claiming date only, not crossed with every claiming date: the claiming
      search runs once, with the first option assumed.
    - Only the `pension` role carries a choice (not `annuity`), as Q23 says. The options share the account's COLA,
      owner and pre-tax treatment; a scenario can override the owner and COLA, but not pick an option.
    - A lump sum dated before the plan starts isn't deposited: by then it's in an account.
  - **P15.13 done** (2026-12-10), after the owner confirmed the file is at schema 11 with no migration notes. Removed:
    the plan migrations (`src/schema/migrations.ts`, v1 to v10) and `MigrationNeedsLedger`; the reference joins
    (`src/engine/model/legacyAssemble.ts`) and `assembleScenario`'s legacy options; `budgetPlanFor`'s
    `debtsFromLoans`/`homeCostsFromBudget` parameters (always on); the ledger-aware read (`readPlan`'s facts loader,
    `baseDateOf`); migration notes and `migrated` from the store protocol, `planSync` and the document store
    (`loadNotes`); the legacy fields `expensesFrom` and `balanceFrom`; `scripts/planCheck.ts`; the v3 YAML fixture and
    the tests of old versions (`test/schema/migrateLedger.test.ts`, the YAML reader's and plan reader's migration
    tests, the v3 continuity test, the v8 income migration tests). `readPlan` refuses an older plan with a message, as
    it does a newer one; the YAML reader reads engine schema 4 only (Q25: it stays for tests and scripts). Entered
    spending's conversion for engine-shaped fixtures moved to `test/fixtureSpending.ts` (shared by `planFixture` and
    the e2e helpers); the per-person rule is `src/schema/perPerson.ts`. Tests: refusal of older plans and older YAML.
    Where the build differs from the task:
    - `budgetPlanItems`' context keeps its `debtsFromLoans` and `homeCostsFromBudget` options: they're the budget
      engine's own switches with their own tests, not schema fields; the plan always turns them on.
    - `oneTimeToGoals` stays: engine-shaped fixtures and ssmodel's continuity tests still convert one-time lines.
    - The ledger's own change-log migrations (`src/store/actionLog/migrations`) are a separate mechanism and stay.
    - Earlier status entries and `docs/unification.md` still name the removed files: they record what was done.
  - **P16.1 done** (2026-12-10). A transaction has one `date` (`src/ledger/transactions/Transaction.ts`): the posted and
    cleared dates, the posted-before-cleared rule, `transactionDate()` and the store's clamp are gone. Change-log
    payload migration 0007 (`src/store/actionLog/migrations/0007_one_date.ts`) rewrites every transaction create and
    update to carry `date`, the later of the two, tracking each transaction's dates in HLC order; the ledger's schema
    is 7, so an older build refuses a migrated file. The materialized store has `transactions.date` (indexed); the
    register, balance assertions, reports, budget actuals and balances as of a date all read it. Tests:
    `test/store/actionLog/migrations/oneDate.test.ts` (each case in the done-when, the Checquery fixture keeping its
    posted dates, and a whole log with old payloads migrated and replayed: the same register order and dates, and
    both statements' balance checks still agree), plus the version bumps in the other migration tests. Sample
    goldens are unchanged (no sample set a cleared date). Where the build differs from the task:
    - The app's uses of the cleared date had to go with the field, so P16.3's code changes are done here: the
      transaction editor's Cleared field, transaction search's Cleared filter and CSV column, and the review queue's
      "Not cleared after N days" list and its setting (Home's count drops them). A link or saved view with `cleared`
      or `days` opens without it. The register's date tooltip and help say to use the statement's date. P16.3 keeps
      the check for any remaining mention.
    - Import keeps its two dates per row until P16.2; a new transaction takes the bank's date (the later of the two,
      since the parsers set the posted date to the earlier), and duplicate detection compares an entered
      transaction's date with both of the row's.
    - `scripts/samples/bigLedger.ts` no longer leaves half the last month's card purchases uncleared, so its
      generated ledger differs slightly (one random draw fewer per recent purchase).
  - **P16.2 done** (2026-12-10). An import row has one date, the bank's (`ImportRow.date`): OFX's `DTPOSTED` (`DTUSER`
    is ignored) and the CSV mapping's date column; the mapping's "transaction date" column is gone, and a saved
    mapping that has one loads without it (`settingsStore`'s `load`). Duplicate detection
    (`src/ledger/import/importRows.ts`) matches by bank id, then a check by its number and amount within 90 days
    (`CHECK_MATCH_DAYS`), then the same amount within three days. A skipped duplicate on another date moves to the
    bank's date (`dateMove`, one `patchTransaction` each, in the import's undo step); the preview row says "Moves from
    Jan 28, 2026 to Feb 3, 2026." with **Keep my date**, and the button and message count the moves. `runLedgerBatch`
    now reads each patched or deleted item first, so a batch with patches undoes exactly. `existingLine` builds
    duplicate detection's view of a transaction (the page and the OFX test shared that code). Tests:
    `test/ledger/import/` (one date from OFX with and without `DTUSER`, the CSV purchase-date column ignored, the
    check-number match and its 90-day limit, `dateMove`), and `test/e2e/import.e2e.ts` (a check entered on Jan 28
    and imported as cleared on Feb 3: January's balance check goes from $800.00 off to agreeing, the register shows
    Feb 3, and Undo puts it back). FR-IMP-2 names the check-number match. Where the build differs from the task:
    - A duplicate the user imports anyway isn't moved: only a skipped one, which is the entered transaction standing
      for the bank's row.
    - The button reads "Import 0 transactions, move 1 date" when there's nothing new, rather than a separate button.
  - **P16.3 done** (2026-12-10). The editor's Cleared field, transaction search's Cleared filter and CSV column, and
    the review queue's "Not cleared" list went in P16.1, with the register's tooltip and help. This sweep found only
    wording: "by posted date" in the Balance history page's description and the report period tooltip, and in code
    comments (the report query service, statements, balance charts, budget actuals and tracking, and the balance
    assertion schema, which now sums entries dated on or before its date). No `clearedDate`, `cleared_date`,
    `postDate` or cleared filter remains outside the frozen migrations (0004, 0007), their tests, the test that the
    old fields are refused, and `settingsStore`'s load, which drops an old CSV mapping's purchase-date column. The
    requirements mention the cleared date only in FR-LED-1's note and the OQ-LED-7 and OQ-LED-10 decisions; the
    help and glossary never had it. With the list gone, the owner's review queue can't list old transactions as not
    cleared.
- **P17 done** (from 2026-12-11). Annuities (D: OQ-RET-7, OQ-RET-8, OQ-RET-9).
  - **P17.1 done** (2026-12-11). The `deferred-annuity` role (Asset: investments; owner, `basis` required, `fee`;
    hints "annuity", "deferred annuity", "variable annuity", "fixed annuity") maps to the plan account
    `deferred_annuity` (owner, balance, `basis`, return, fee) and the engine kind of the same name. The plan schema is
    12; a schema 11 plan reads as it is and is saved as 12 (`readRawPlan`), since 12 only adds the account kind, so
    the owner's file needs no migration. The engine grows it at its return less its fee with no tax and no RMD, the
    survivor takes it at the first death with its basis, and the after-tax estate counts its value less the heir tax
    on its gain (in `runPath`'s terminal wealth, where the estate is figured, not `metrics.ts`). Until P17.2 the
    withdrawal strategy doesn't draw it. Accounts in the plan shows its basis in the cost basis column: the ledger's,
    or this scenario's `override.basis` when one is entered there (clearing it goes back to the ledger's). Tests:
    `test/engine/accounts/deferredAnnuity.test.ts` (attributes, the role map's suggestion, `engineAccountFor`, the
    basis override, a year's growth less the fee with tax unchanged, the estate's heir tax on the gain) and a schema
    11 case in `test/store/plan/planDocument.test.ts`. Where the build differs from the task:
    - The role map's suggestions already match by account type, so the Annuity income role's "annuity" hint never
      caught an asset account; nothing changed there.
    - The reports' investment groupings read the role's section, so the new role is grouped with investments
      unchanged.
  - **P17.2 done** (2026-12-11). `data/rules/irs/annuities.json` holds the 59½ age, the 10% additional tax and the
    gains-first date with their sources (`annuityRules`). `src/engine/accounts/deferredAnnuity.ts` takes a
    withdrawal gains first and lowers the basis by the rest. The solver's `TaxDelta` gains `annuityGain`: ordinary
    income and net investment income (the federal evaluator's new `extraNii`), and the additional tax by the owner's
    age in the year (the survivor's own once a spouse takes the account). The conventional order draws it after
    taxable and before traditional; bracket-fill draws its gain in the traditional pass and its basis (gains used up)
    right after cash; `completeOrder` puts it after taxable in a custom or shortfall order saved without it (other
    kinds left out still go at the end, as before). Explain shows a withdrawal's gain and basis and the additional
    tax, and the AGI section its taxable part. Worked example 11 in `docs/worked-examples.md`. Tests: gains first
    then basis, the additional tax at 59 and not 60, NIIT above the threshold, a tax-free withdrawal once the gains
    are used up, each strategy's order, a plan year at 59 and 60, and SC's treatment. Goldens unchanged. Where the
    build differs from the task:
    - SC (checked against SC Code §12-6-1170(A)(2), 2026-12-11): the retirement income deduction covers qualified
      plans only, so a non-qualified annuity's gain is SC income with no retirement deduction (the age-65 deduction
      still applies). The engine passes the gain to the state in AGI and not as retirement income; no SC table
      changed. FR-TAX-14 says so.
    - The age test is yearly: an owner who is 59 in the year pays the additional tax on the whole year's taxable
      withdrawals, even after turning 59½ (a conservative simplification).
    - Death distributions to heirs aren't modeled (the estate counts the heirs' tax), so their exemption from the
      additional tax needs no code.
    - Strategy's custom order has no editor; Setup › Saving's shortfall order lists the deferred annuity.
  - **P17.3 done** (2026-12-11). The Annuity role gained `fundedBy` (a link to a deferred annuity, traditional IRA,
    traditional employer plan, SEP IRA or traditional solo 401(k)), `amountUsed` and `quotePremium`; `annuityFacts`
    carries them with the funding account's role, and a linked annuity is non-qualified when a deferred annuity pays
    for it, qualified otherwise, with no basis of its own. The engine's `Annuity` (and `AnnuityOverride`,
    `PlanAnnuity`) gained the same three fields; `prepare` finds the account by ledger id or plan id and sets
    `funding` (an account of another kind, or none, leaves the annuity as it was). On the path, in the first
    payment's year and after that year's RMDs, `annuitize` takes the amount used (or what's there), moves the
    deferred annuity's basis over in the share taken, and scales the payment by the amount taken over the quote's
    premium (or over the amount used); the year row records it (`annuitized`), and the detail strip and the funding
    account's Explain show the month, amount and payment. The role map reports `annuity-mismatch` (after-tax flag,
    basis or exclusion ratio that disagree with the link; a missing exclusion ratio on a deferred annuity's is a
    warning). Other income shows the funding fields and "Paid for by …"; Accounts in the plan notes when the money
    leaves. Tests: `test/engine/cashflow/annuitize.test.ts` (the amount and scale, one move in the first payment's
    year, the quote's premium, the carried basis and when its exclusion ends, the RMD base, an owner who dies first,
    the facts and the role-map problems) and `test/e2e/annuity.e2e.ts` (the balance moves to income in 2030 on
    Results). Goldens unchanged. Where the build differs from the task:
    - The money moves as of the year's start (after the RMD, before withdrawals), so the year's return isn't figured
      on it; with a first payment later in the year the account loses those months' growth. Payments still start in
      their month.
    - Without a quote's premium, a balance short of the amount used still scales the payment (by the amount used).
    - Planned annuities can name a funding account too (the schema allows it), but Setup's planned grid doesn't show
      the fields yet.
    - An annuity funded by an account and already paying before the base date is treated as before (the ledger's
      balances already reflect the move); its basis is its own exclusion ratio's, uncapped.
    - The owner who dies before the first payment never buys it; the account passes on as usual.
  - **P17.4 done** (2026-12-11). A pending choice's options gained `keep` (at most one) and an annuity option's
    `quotePremium`, in the ledger (`src/ledger/pensions/choice.ts`) and the engine (`PensionOptionE`); the engine's
    choice gained `fundedBy`, `amountUsed` and `exclusionRatio`. The Annuity role has the "Pending choice" attribute;
    the role map reports a pension offering keep, an annuity offering a lump sum, or an annuity choice with no
    Paid for by. `prepare` runs keep as no annuity and an annuitize option as the linked annuity on that quote
    (`fundedAnnuity`, so the account moves as in P17.3). `pendingChoices` and the Console's runner were already
    generic, so annuity choices run beside pension choices on the same paths. Explain adds what keeping means and
    each quote's break-even against the amount used (else the funding account's balance today). The Console card
    reads "Annuity decision", "keep the account" and the quote's premium; Setup › Other income's editor offers keep
    or a quote, with the premium. Tests: `test/engine/recommend/annuityChoice.test.ts` (the variants, Explain, the
    schema, the write-back, the facts, the role-map rules) and `test/e2e/annuity.e2e.ts` (the Console compares keep
    with two quotes and choosing single life writes the account). Goldens unchanged. Where the build differs:
    - Choosing keep keeps the choice, marked chosen (as a lump sum does), rather than removing it, so the plan
      doesn't report the annuity's missing payment and the decision stays on record; FR-RET-12 updated.
    - `src/engine/recommend/pension.ts` keeps its name.
    - Fixed: after a choice was made, a Console result from before it could be shown against a different choice and
      crash; each comparison now carries its choice's label and is shown only while it still fits.
  - **P17.5 done** (2026-12-11). Chris and Pat (S6) have a variable annuity: Variable annuity (Chris), $150,000 with
    $110,000 of basis and a 1.25% fee, and Income annuity (Chris), linked to it, with a pending choice: keep the
    account, or annuitize the whole balance at 67 on two quotes ($880 a month single life, $770 joint and 100%
    survivor, exclusion ratio 0.55). S6's golden changed: 31 accounts (was 29), 1,165 transactions (was 1,164), net
    worth $2,239,974 (was $2,089,974) and median estate $5,739,000 (was $5,483,000), with keep assumed. Its tests
    pick the pension's choice by label and check the annuity's choice. `docs/release-check.md` has the annuity
    checks; the how-to "Plan an annuity" (`src/help/how-to/plan-an-annuity.md`) walks the three cases and is linked
    from the help of Accounts in the plan, Other income and the Console. `test/e2e/annuity.e2e.ts` opens the sample
    with the annuity in Accounts in the plan, its choice on the Console and the help links; `pension.e2e.ts` scopes
    its locators to the pension now that the sample has two choices. The release notes are for when it ships.
- **P18 done**
  - **P18.1 done** (2026-12-13). `Lease` (`src/store/ledger/ledgerFile.ts`) replaces `OpenBy` in the `open_by`
    metadata row: device id and name, `beat`, `at`, `activeAt` (rounded to the minute) and `released`; an older
    build's marker reads as a held lease with beat 0. `inspect` returns it; the worker's `setLease` replaces
    `setOpenBy`. The rules are in `src/store/file/lease.ts`: `LeaseWatch` (when this device last saw the lease change,
    by its own clock), `leaseStatus` (free, mine, held, stale), `takeLease`, `beat`, `release`, `isIdle`, `isActive`,
    `checkSave`, `followerAction`, `settled`, `requestAction` and the timings' defaults. `src/app/files/activity.ts`
    tracks the last input. The writer takes the lease on open, beats every 2 minutes (saving), and marks it released
    on close instead of clearing it. Settings (this computer's): `shareIdleMinutes` (15; 5 to 120, or never) and
    `autoTakeover` (on), with the device name, in a new "Sharing with another computer" section of File settings;
    `timings()` in `plensFile.ts` adds the URL overrides. Tests: `test/store/file/lease.test.ts` (each status and
    decision, a holder whose clock is three hours off, two devices taking over at once, requests) and the lease's
    round trip in `ledgerFile.test.ts`. Where the build differs from the task:
    - There was no setting for the device name in the app (it was always "This device"); File settings has it now.
    - The request to edit is a small file beside the `.plens` file, not a field in the lease: a read-only device
      writing the shared file itself could put an out-of-date copy over the writer's last save when the sync service
      is behind. `EditRequest` and `parseRequest` are in `lease.ts`; the request file comes in P18.3, which therefore
      also brings the folder grant planned for P18.5.
  - **P18.2 done** (2026-12-13). Opening a file whose lease another device holds (`leaseStatus` `held` at first
    sight) opens it read-only (`openReadOnly`) and attaches a follower instead of asking "Open anyway"; the
    `other-device` prompt and its dialog are gone. `FileFollower` (`src/store/file/follow.ts`) checks the file every
    `followMs` (modified time and size first, then `inspect`'s content version and lease), reloads the snapshot and
    the plan when the content changes, and feeds the lease to a `LeaseWatch`. `usePlensFile` gained `share` (the
    lease, its status, how long it's been unchanged), shown by `ShareBanner` under the toolbar ("Read-only: Pat's
    laptop is editing, active 3 minutes ago") and in the status bar ("Read-only: open on …"). A second tab's reload
    now reloads the plan too. The e2e harness `test/e2e/sharedDisk.ts` gives each browser context its own copy of a
    synced folder in the test process, with an optional delay; `test/e2e/share.e2e.ts` opens the file on two devices
    and follows an edit; `plens.e2e.ts` expects read-only where it used to answer the warning. Unit tests:
    `test/store/file/follow.test.ts`. Where the build differs:
    - The lease's last activity is the exact time, not rounded to the minute (rounding made "active just now" read
      "a minute ago").
  - **P18.3 done** (2026-12-13). The worker gained `promote` (a read-only session becomes the writer on the file's
    current bytes, with its key: no password again) and `demote` (the writer becomes read-only). In
    `plensFile.ts`: the writer checks every `followMs` for idleness and for a request to edit; `handOver` saves,
    marks the lease released, demotes and follows; `takeOver` reads the file, takes the Web Lock, promotes, writes
    its lease and the file, waits `settleMs` read-only, and edits only if the lease is still its own (otherwise it
    demotes and follows, saying who took it). The follower takes over when `followerAction` says so, after each check
    and on input. The request to edit is `<name>.request` beside the file, written by **Ask to edit** and read by
    the writer, which hands over at once if idle 2 minutes, otherwise asks (`edit-request` dialog) and hands over
    when unanswered; Keep editing deletes the request and the asker is told. **Take over now** confirms, naming the
    editor and its last activity. The folder grant (`allowShareFolder`, per file in IndexedDB, checked with
    `resolve` to be the file's own folder) is on the banner and in File settings. Tests: `share.e2e.ts` (A idle,
    B takes over, B's edit reaches A, A asks, B hands over, A takes it), repeated five times without a failure;
    `plensSecurity.e2e.ts` opens a second device read-only instead of answering the warning. Where the build differs:
    - The folder grant came here from P18.5, with the request file (see P18.1).
    - Input before a hand-off doesn't count toward taking the file back, and after a hand-off on request this
      computer waits three checks and the settle time before its own input does, so the asker gets it.
    - A computer waiting for an answer to its request counts as active, so it takes the file when it's handed over.
    - Unapplied what-ifs and undo history aren't mentioned at a hand-off: undo history is per session already (it
      clears whenever the file reopens), and what-ifs stay in this window either way.
  - **P18.4 done** (2026-12-13). The writer's save (`attachWriter` in `plensFile.ts`) checks first: unless the file
    on disk has the modified time and size of this computer's own last write, it reads the disk's content version and
    lease (`inspect`) and saves only if `checkSave` passes (with the lease it took the file from accepted until its
    first save writes its own; `checkSave` gained that argument). It records the version saved (the worker's new
    `contentVersion`). A refusal stops the writer (`onSaveRefused`): its changes since the last save, if any, go to
    this browser's rolling backups, it demotes to the file as on disk and follows it, and a dialog (`set-aside`) says
    who has the file and offers **Save my changes as a copy…** (`<name> (<device> <date>).plens`). Closing with a
    refused save keeps the changes in the backups and closes without the "close anyway?" question. Tests: the
    took-from case in `lease.test.ts`; `share.e2e.ts` (B takes over while A has the file open; A's edit is refused,
    set aside and saved as a copy; the shared file has B's version), repeated five times. Where the build differs:
    - The set-aside changes are kept in the rolling backups, not left in the working copy: offering a working copy
      ahead of the file at the next open (as after a crash) would invite putting it over the other computer's
      changes.
  - **P18.5 done** (2026-12-13). With the folder allowed (P18.3), each check (writer or follower) scans it for
    conflict copies: `isConflictCopyName` in `lease.ts` matches OneDrive's `<name>-<computer>.plens`, Google Drive's
    `<name> (1).plens`, Syncthing's `<name>.sync-conflict-….plens` and Dropbox's `<name> (… conflicted copy
    …).plens`, and a match counts only if its file id is the open file's (each copy inspected once per modified time
    and size). `ConflictBanner` under the toolbar names each copy and when it changed, with **Open read-only** (closes
    the file and opens the copy read-only; the status bar says "Read-only: a conflict copy"), **Move to the backup
    folder** (choosing one if needed) and **Ignore** (until the copy changes). The how-to "Share a file between two
    computers" (`src/help/how-to/share-a-file.md`) covers the OneDrive setup, the banners and conflict copies; File
    settings' help links to it; the glossary has "Lease" and "Conflict copy"; `docs/release-check.md` has the
    two-laptop checks to do by hand. Tests: the names in `lease.test.ts`; `share.e2e.ts` (a copy reported, another
    file's look-alike not, Ignore until it changes, Open read-only). `bun run check:all` passes. Not done here:
    - The manual two-laptop check in the release check needs two real computers with OneDrive; it's the owner's to
      do before the release that includes P18.
    - The release notes are for when it ships.
    - Fixed from P18.4 (found by `check:all`): a new file saved over an existing file of the same name was checked
      against that other file and refused; a save is now checked only when the file on disk is the same file (same
      file id), and a file there that isn't a ledger doesn't stop it.
  - **P18.6 done** (2026-12-14). `wokeUp` and `wakeHoldOver` in `lease.ts`, with `wakeMs` (2 min) and `wakeHoldMs`
    (1 min) in `LeaseTimings`. `attachWriter` notes the time at the watchdog, the heartbeat, each save and the page
    becoming visible; after a gap it holds saves (`SaveGuard.holdUntil`) until the disk's modified time and size
    differ from its own last write, or the hold ends, then checks as before. While held the status bar says
    "Saving…". Tests: the rules in `lease.test.ts`; `share.e2e.ts` wakes A with `page.clock.fastForward` while B's
    takeover is 15 s away through `SharedDisk.delayMs`, and A shows the set-aside dialog without writing the file (the
    test fails with wake detection off). `SharedDisk` records every write.
    - Fixed on the way: `Autosaver.flush` returns false when a change arrives during the save, and closing or handing
      over writes the released lease just before saving, whose change notice could land mid-save: close then asked
      "Close anyway?" and a hand-over gave up. The extra wait made it show in the e2e tests. `flushAll` saves again
      until nothing is pending, and closing and handing over use it.
    - A close or hand-over right after waking waits for the hold too (up to a minute).
- **P19 done**
  - **P19.1 done** (2026-12-14). `planAccountRows` (`src/engine/model/fromLedger.ts`) runs each linked entry through
    `followRole`: the role's account (`engineAccountFor`) decides the kind. The same kind keeps the entry with the
    role's owner, beneficiary and inherited-IRA facts over it; another kind is the role's account with the entry's id,
    return and fee (the role's fee first, as a deferred annuity's), and the row has `roleChanged: { from }`. A role
    the plan doesn't model drops the row. Accounts in the plan lists changed accounts above the table ("Accounts whose
    role changed") with **Save in its new kind**; saving any edit to the row stores it in its new kind too. Tests:
    `test/engine/model/followRole.test.ts` (same kind, owner change, kind change, the role's fee, an unmodeled role);
    `annuity.e2e.ts` changes an IRA with a stored entry to a deferred annuity and saves it. The samples' goldens are
    unchanged.
  - **P19.2 done** (2026-12-14). Plan accounts gained `included` (`planBalance` in `src/schema/model.ts`); a
    left-out account is a row with `included: false` and isn't in `scenarioAccountsFromLedger`. Accounts in the plan
    has an **In this scenario** column, as Debts has, rather than the Leave out and Include buttons planned.
    `ledgerAccounts` is gone from the schema (13) and from every row builder (accounts, debts, real estate,
    annuities, income streams, saving from pay). `leaveOutUnlisted` (`src/engine/model/leaveOutUnlisted.ts`) is the
    upgrade: it runs each builder on the scenario and adds an `included: false` entry for each ledger account that
    would join, and for every income-stream account (with a yearly amount or not yet). `readPlan` upgrades schemas 11
    and 12 (`readPlan(db, codec, loadFacts)`; the store worker's `planGet` passes `loadLedgerFacts`, as P15.2's
    migrations did) and returns `upgraded` and `notes`; `loadFilePlan` saves an upgraded plan at once unless the file
    is read-only, and a notice names what was left out in each scenario. Tests: `leaveOutUnlisted.test.ts` (every
    kind left out, nothing new in the assembled plan; what's listed stays), the upgrade in `fromLedger.test.ts` (the
    accounts assembled are the same as under 'linked', upgrading twice changes nothing, including one brings it in)
    and `payFromLedger.test.ts` (a paycheck line); `planDocument.test.ts` (11 and 12 read as 13, a 'linked' plan is
    upgraded with the ledger and refused without it); `annuity.e2e.ts` leaves an account out and includes it again.
    The samples' goldens are unchanged. Not done here:
    - No e2e test opens a schema-12 file: the browser can only store schema 13, so the upgrade is tested in the
      store's unit tests.
    - The owner's file is the one with 'linked' scenarios; open it after the release and read the notice.
- **P20 done**
  - **P20.1 done** (2026-12-15). `CalculatorLine` (`src/app/shell/CalculatorLine.tsx`) below the header and banners,
    opened by `CalculatorButton` in the header (`calculatorOpen` in the UI store), so it stays as pages change.
    `calculatorAnswer` (`src/lib/calculator.ts`) evaluates with the amount fields' `evaluate` and formats: two places,
    more only when the result has them (up to ten). The answer follows after 400 ms, or at once on Enter. Help: the
    how-to **Work out an amount**. Tests: `test/lib/calculatorAnswer.test.ts`; `calculator.e2e.ts` (open and close
    by the button, the X and Escape; the answer and an error; it stays across pages; copy closes it).
