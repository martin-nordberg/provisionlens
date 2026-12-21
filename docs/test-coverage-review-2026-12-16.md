# Test coverage review, 2026-12-16

A review of what the unit and end-to-end tests check, at commit afc21de (209 unit test files, 1,891 tests; 66 e2e files
and 2 browser files, 186 tests; about 36,000 lines of tests). Unit coverage was measured with `bun test --coverage`
(lines and functions; Bun reports no branch coverage). E2e coverage wasn't measured; it was mapped by reading which
pages and flows each test drives and what it asserts. "Covered" below means a test asserts the result, not only that
the code ran.

Severity: **High** is a number the household acts on, or a data path, with no test that would catch it being wrong.
**Medium** is logic that is run but not checked, or checked only in its common case. **Low** is a narrow path, a
measurement gap or test hygiene.

## Summary

| # | Finding | Area | Severity |
| --- | --- | --- | --- |
| T1 | The goal report (chance fully funded, status, reserve, on-track contribution) has no correctness test | Engine | High |
| T2 | The budget's estimated tax is tested only for wages | Engine | High |
| T3 | Several plan features are outside the differential test | Engine | Medium |
| T4 | Building years: solo 401(k) and the HSA limit are untested | Engine | Medium |
| T5 | Plan-only income and property rows, and saving overrides to an account, are untested | Engine | Medium |
| T6 | Scenario state, ledger undo and query refresh have almost no unit tests | State | Medium |
| T7 | File settings and file-handling paths with no e2e test | App | Medium |
| T8 | The store worker's protocol is exercised by only four browser tests | Store | Low |
| T9 | Recommendation wording for no date meeting the floor, and for couples | Engine | Low |
| T10 | No branch coverage, and no coverage measured for e2e | Tooling | Low |
| T11 | The Monte Carlo golden test is still flaky under load | Test hygiene | Low |

What is in good shape is listed at the end.

## Measured unit coverage

Lines covered, of files the unit tests load. Files no unit test loads count as 0% in "all source" below but aren't in
the per-area figures. Most of those are type-only service interfaces (`src/ledger/services/I*.ts`), React pages, or
browser-only modules.

| Area | Lines | Covered |
| --- | --- | --- |
| `src/engine` | 9,568 | 95.7% |
| `src/ledger` | 5,078 | 97.5% |
| `src/schema` | 1,083 | 99.2% |
| `src/samples` | 1,107 | 100% |
| `src/store` | 2,809 | 91.5% |
| `src/worker` | 220 | 80.0% |
| `src/app` (loaded files) | 4,793 | 51.8% |
| `src/state` | 596 | 40.8% |
| All source, unloaded files at 0% | | 39.3% |

The UI is left to e2e by design. The gaps that matter are logic modules below 80%:

| File | Lines covered |
| --- | --- |
| `src/state/scenario.ts` | 7.5% (0 of 26 functions) |
| `src/state/ledgerUndo.ts` | 9.5% |
| `src/engine/goals/report.ts` | 14.1% |
| `src/state/ledgerFacts.ts` | 14.6% |
| `src/store/file/backup.ts` | 45.4% (pruning tested, OPFS I/O not) |
| `src/state/storeClient.ts` | 46.2% |
| `src/engine/budget/estimatedTax.ts` | 69.7% |
| `src/ledger/pensions/choice.ts` | 76.6% |
| `src/engine/building/yearSaving.ts` | 77.6% |
| `src/engine/model/realEstateFromLedger.ts` | 80.0% |
| `src/engine/recommend/claims.ts` | 82.8% |
| `src/engine/model/incomeFromLedger.ts` | 85.8% |

`src/engine/explain/plans.ts` and `trace.ts` aren't loaded by any unit test. The explanation e2e test drives them.

## E2e coverage

Every page in `sections.ts`, plus the college goal, onboarding and the glossary, is opened with a sample household by
`a11y.e2e.ts`, in both themes, with axe and a keyboard-reach check. So every page renders without error and is
reachable. Beyond that, functional tests are thorough for the ledger reports, the register, import, budget, Setup,
sharing between two computers, encryption and backups. They are thinner for the Building Years pages (rent vs. buy,
earliest retirement and saving are each driven by one test in `goals.e2e.ts`), and they check few numbers on the plan
pages (see T1).

---

## T1 The goal report has no correctness test — High

`src/engine/goals/report.ts` (14% of lines) computes what the Dashboard, Goals, the goal detail and Whole life show for
each goal:
- the chance it's fully funded, with its own fund paying within 1% or the path paying as it falls due;
- its status: on track, at risk or off track;
- the reserve's median and bands over time;
- the contribution that keeps it on track.

No unit test imports it. `goals.e2e.ts` accepts any status (`/(On track|At risk|Off track)/`) and any text with a `%`,
so a wrong probability or a swapped status threshold would pass.

**Fix:** unit tests on small Monte Carlo results with known answers:
- every path funded, none funded, and half funded;
- a fund that is 0.5% short, which counts as funded, and one 2% short, which doesn't;
- each status threshold;
- the on-track contribution against `levelContribution` worked by hand.

## T2 The budget's estimated tax is tested only for wages — High

`estimateBudgetTax` (`src/engine/budget/estimatedTax.ts`) gives the This Year and Next Year pages the tax owed, the
refund, and whether withholding is enough. Its two tests (`toPlan.test.ts:157`, `:184`) use wage income. Lines 84–125
are never run. That code handles:
- self-employment income, interest, dividends, capital gains, Social Security and pension;
- federal, state and payroll withholding, and estimated payments;
- itemized deductions.

A sign error or a misrouted role, such as estimated payments counted as withheld state tax, would change the amount
owed shown to the household.

**Fix:** a table test with one budget line for each tax role. Compare against `federalTax` and `payrollTax` called
directly, and check that each kind of payment reduces the right total.

## T3 Several plan features are outside the differential test — Medium

The differential tests (`test/differential.test.ts`, `differentialBuilding.test.ts`) compare the engine with the
independent reference engine on fixtures and 200 random households. Several features are left out of them, so they
rely on targeted unit tests alone.

- **Stripped from the fixture comparison:** inheritances, the home, annuities and Roth conversions (`differential.test.ts:40`).
- **ACA marketplace and the premium tax credit:** the reference has no model of them, so the random households use
  COBRA before 65. That leaves out the solver's cliff handling from C3.
- **Building years:** `differentialBuilding.test.ts` covers wages, employer plans, IRA phase-outs, loans and the
  waterfall. It leaves out the solo 401(k), the HSA and self-employment.
- **Early withdrawals:** random births run from 1958 to 1968, so the reference's 59½ rule from C1 is rarely reached.

**Fix:** widen the random births to about 1975 so early withdrawals happen. Add Roth conversions to the reference; its
bracket-fill code is most of what that needs. Record in the test which features are out of the comparison, so the list
can only shrink deliberately.

## T4 Building years: solo 401(k) and the HSA limit are untested — Medium

In `src/engine/building/yearSaving.ts` (77.6% of lines), two paths never run:
- the solo 401(k) branch at lines 140–159: the deferral, the employer contribution, the Roth share, and the warning
  when the deferral is over the limit;
- the HSA branch at lines 188–200: room under the family or self-only limit, and the excess warning.

A self-employed household's saving room comes from these paths.

**Fix:** unit tests with net profit above and below the point where the deferral limit binds. Add an HSA contribution
over the limit, for each of self-only coverage, family coverage, and age 55 or older.

## T5 Plan-only rows, and saving overrides to an account, are untested — Medium

`incomeFromLedger.ts` (lines 367–387) and `realEstateFromLedger.ts` (lines 125–142) build rows for income streams and
properties entered in the plan without a ledger account. No test runs those branches.

`annuityAttrs` and `streamAttrs` (`incomeFromLedger.ts:428–452`) write a linked row's overrides back to the account.
They convert dollars to cents, months to dates, and `qualified` to `nonQualified`, and they are untested. A wrong
conversion here saves a wrong value into the ledger.

**Fix:** a round-trip test for each: account attributes, then the plan row, then overrides, then attributes again. The
attributes should be unchanged except for the overridden fields. Also test one plan-only row of each kind.

## T6 Scenario state, ledger undo and query refresh have almost no unit tests — Medium

Three modules in `src/state` are checked only through the e2e tests:
- `scenario.ts` (7.5%; 0 of 26 functions): scenario create, copy, rename and delete, and what-if overrides and how
  they're applied.
- `ledgerUndo.ts` (9.5%): the undo and redo stacks. `compensation.ts` is fully tested, but how the stacks record,
  replay and clear isn't. Clearing on open and close, and redo after a new change, are unchecked.
- `storeClient.ts` (46%): `affects()` and `useStoreQuery`'s refresh, which decide whether a page shows new data after
  a change.

`undo.e2e.ts` and `scenarios.e2e.ts` cover the main paths. Edge cases are cheap to test here and expensive in a
browser, for example: undo after the file is reopened, a what-if on a removed goal, a change to an entity that a query
doesn't read.

**Fix:** unit tests against the Zustand stores, with a fake store client. `test/state/storeClient.test.ts` already
has one.

## T7 File settings and file-handling paths with no e2e test — Medium

`plensFile.ts` and the new `fileSettings.ts` are only 5% unit-covered; that is expected for orchestration code. The
e2e tests cover most flows:
- autosave and reopen;
- crash recovery;
- a read-only second tab;
- recovery-key open;
- encryption off and on;
- backups on close and on hide;
- handing the file over when idle, taking it over, and asking to edit;
- set-aside changes, including when the backup fails;
- waking after a takeover;
- conflict copies.

Not covered:
- **Change password…** in File settings: the dialog flow without a password given. The recovery-key test only uses
  the path that receives a password.
- **New recovery key…** in File settings: there's a store-level unit test, but no UI test.
- **Move a conflict copy to the backups** (`moveConflictToBackups`).
- **Closing a refused file when the backup fails** (the Q1 path in `closePlens`), and the "Discard my changes"
  answer there.
- **A failed write to the backup folder** (the warning toast).
- **Logged errors:** no test checks that the failures Q1 now logs appear in Copy diagnostics.

**Fix:** extend `plensSecurity.e2e.ts` and `share.e2e.ts`. The shared-disk mock can already fail saves, and
`fsaMock` can deny a folder.

## T8 The store worker's protocol is exercised by only four browser tests — Low

`store.worker.ts` (348 lines) runs only in a browser. `test/browser/storeWorker.browser.ts` covers:
- creating through the protocol, with its change notification;
- exporting and reopening with the password, and error codes;
- working-copy recovery;
- exclusive working copies, and a read-only snapshot.

The rest of the ops are reached only through the UI in e2e: plan read and write, plan history and restore, password,
encryption, lease and inspect. The browser-only modules `lock.ts`, `broadcast.ts`, `handles.ts` and `opfs.ts` are
likewise covered only by e2e. A protocol-level browser test per group of ops would catch a dispatch or field-name bug
(such as D3's `id` clash) without the UI.

## T9 Recommendation wording for no date meeting the floor, and for couples — Low

`recommend.ts:76–79` writes the message when no claiming date meets the success floor. `:100–105` writes the runner-up
line for two claimants. In `claims.ts`, `describeClaim` for a couple (lines 43 and 53) is also untested. These are the
lines the Console shows as the recommendation.

**Fix:** a unit test of each with fabricated metrics.

## T10 No branch coverage, and no coverage measured for e2e — Low

Bun's coverage reports lines and functions only. `path.ts` at 99% of lines says little about which combinations of
conditions run; the differential property tests are what cover those. Nothing measures which UI code the e2e suite runs.

**Fix:** occasionally run the e2e suite with Playwright's V8 coverage (`page.coverage`, or `monocart-reporter`) to
find components that never run. If branch figures matter, run the engine tests under c8 or Istanbul with Vitest.

## T11 The Monte Carlo golden test is still flaky under load — Low

Under `bun test --coverage`, one test failed on the first run and passed on the rerun. That matches the Monte Carlo
golden test timing out at Bun's 5-second default when the machine is busy, as during the code review fixes.

**Fix:** give that test an explicit timeout (for example 30 s), so it fails only on a real regression.

---

## In good shape

- **Engine and ledger:** 95.7% and 97.5% of lines, with tests that cite their IRS, SSA and state sources, and worked
  examples (`workedExamples.test.ts`).
- **Differential testing:** the engine is checked against an independent reference engine on fixtures and 200 random
  households per property. Money conversion, formatting and the register balances have property tests too.
- **Samples:** eight sample households with golden outputs (`test/samples`), regenerated deterministically.
- **Every page:** opened in both themes with axe and a keyboard-reach check.
- **Sharing:** the two-computer scenarios (`share.e2e.ts`) simulate a sync service, including a laptop waking after a
  takeover.
- **Speed:** report render times are held to a budget (500 ms, median of three) on a 30,000-transaction ledger.
