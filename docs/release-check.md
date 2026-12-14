# Release check for 0.1.0

P11.5 [FR-PRD-8, NFR-TEST-8, NFR-TEST-12], 2026-12-01: the requirements walked through against the app, the sample
households reviewed, and the household's own plan checked. The gap list at the end is what's left; each item needs
the owner's agreement as a known issue, or a fix, before the first friend installs the app.

## Requirements

- **261 requirement IDs** (FR, NFR and RPT) in `provisionlens-requirements.md`.
- **Every one is covered by a plan task except four reports marked Later** in the report catalog:
  - RPT-LED-20 (recurring charges) and RPT-LED-21 (unusual transactions);
  - RPT-BUD-11 (budget history) and RPT-RET-2 (joint claiming map).
- **Five more are met but had no task.** FR-UI-36 and FR-UI-37 came in P10.5 and earlier pages. The storage, role and
  report tests (NFR-TEST-14 to NFR-TEST-16) cite their IDs in the test files.
- **Fourteen IDs were never cited in code or tests, so I checked each by hand:**
  - Met, with no citation:
    - FR-BLD-7: Monte Carlo varies returns, inflation and mortality.
    - FR-GOAL-32: the last vehicles goal ends at an age.
    - FR-HLP-7: tooltips and explain-a-number.
    - FR-PRD-3: `rule-data.md` is the yearly checklist.
    - FR-RET-4: the Trustees cut is the default, with no cut and a custom cut as options.
    - FR-RET-7: pensions use the annuity model.
    - FR-ROLE-12: a 401(k) is two accounts, traditional and Roth.
    - FR-UI-32: done in P11.1.
    - NFR-SIM-3: `bench/longHorizon`.
    - RPT-BLD-6: the college goal's chart, gap and leftover.
    - RPT-RET-1: the Retiring Years Console and Results.
  - Fixed: FR-RET-5. The inheritances section was hidden only under 45; it is now off until turned on, at any age.
  - Open: FR-PRD-1 (hosting) and FR-PRD-8 (the first release), deferred (see the gaps).
- **The deviations recorded in the plan's status section** (P5 to P10) are deliberate. Each is described there.

## Sample households (NFR-TEST-12)

- **All eight checked.** Each regenerates identically from its seed, applies cleanly to a real store and has no role
  problems. Its plan runs with no warnings besides IRMAA surcharges decades out. Its golden summary matches
  (`test/samples`). Its main pages open with its data (balance sheet, budget vs. actual, budget editor, goals,
  Retiring Years setup), and every page passes axe in both themes (`samples.e2e.ts`, `a11y.e2e.ts`).
- **Found and fixed during the review:**
  - S7's care reserve took no starting balance (fixed in P10.1).
  - A sample's plan load could redirect to Retiring Years › Setup (fixed in P10.4).

## Annuities (P17.5, FR-RET-10 to FR-RET-12)

Check these by hand before a release that includes P17, in the sample "Chris and Pat: near retirement" and in a
plan of your own:

- **Add one.** Give an asset account the Deferred annuity role, with owner and basis. It's in Setup › Accounts in the
  plan as a deferred annuity with its basis, in the balance fan by account, and in the withdrawal order after the
  brokerage account. A withdrawal before 59½ shows the additional tax in Explain.
- **Link it.** Give an income account the Annuity role, with Paid for by set to that account. Other income says "Paid
  for by …", Accounts in the plan says when the money leaves, and on Results the account's year-end balance is $0 in
  the first payment's year while Other income starts that year. The role map flags an after-tax flag or basis that
  disagrees with the link.
- **Choose.** In the sample, the Retiring Years Console has an "Annuity decision" card for Income annuity (Chris):
  keep the account, single life or joint and 100% survivor, with the recommended one, Explain's reasons and each
  quote's break-even age. Choose writes the decision; Undo takes it back. Choosing keep leaves the choice marked
  chosen and no annuity in the plan.
- **Help.** Setup › Accounts in the plan, Setup › Other income and the Console's help link to "Plan an annuity".
- **Sample results.** S6's golden changed with the annuity: two more accounts, one more transaction, net worth
  $150,000 higher, and the median estate $256,000 higher (keep is assumed until a choice is made).

## Sharing a file between two computers (P18, FR-STO-11 to FR-STO-16)

Check these by hand before a release that includes P18, on two real Windows laptops with the file in a OneDrive
folder marked "Always keep on this device", both on the new build, each with its own computer name and the folder
allowed (File settings › Sharing with another computer):

- **Open on both.** The first to open edits; the second shows "Read-only: <name> is editing" and follows an edit
  made on the first within about half a minute (sync time plus the 20-second check).
- **Idle hand-off.** Leave the editor unused past its idle time (set 5 minutes to make it quicker): it hands over, and
  the other takes the file as soon as it's used, after its settle wait. Its banner goes away and edits save.
- **Ask to edit.** From the read-only laptop, while the editor is in use: the editor is asked; **Keep editing** tells
  the asker; asking again and **Hand over** (or no answer for two minutes) hands it over.
- **Asleep mid-edit.** Close the editor's lid with unsaved changes. After ten minutes the other laptop says it has
  stopped and takes the file when used (or use **Take over now**). Wake the first and edit: it turns read-only,
  offers **Save my changes as a copy…**, and the shared file keeps the second laptop's version. Try it once editing
  the moment the lid opens, before the Wi-Fi reconnects: the status bar says "Saving…" until OneDrive catches up,
  and no conflict copy appears.
- **Conflict copy.** Take both laptops offline, edit the file on each (force it with **Take over now**), and go back
  online: OneDrive makes a `-<computer>` copy, and the app warns of it with Open read-only, Move to the backup folder
  and Ignore.
- **Help.** File settings' help and the how-to "Share a file between two computers" describe what's seen.

## The household's own plan (NFR-TEST-8)

- **The household YAML in `private/`, checked with the current engine.** Amounts are not recorded here.
  - It parses and its one scenario runs.
  - Two warnings, both plan advice rather than data problems: IRMAA surcharges in some years, and an inherited
    IRA's 10-year deadline (with a suggestion to spread the withdrawals).
  - Five one-time expense lines would become goals, with the results unchanged.
- **The `.plens` file (converted 2026-11-24) is in the household's browser and on its disk.** It isn't in this
  repository, so checking it is a step for the owner (gap 5).

## Gaps (known issues to agree on)

1. **Hosting and the CI deploy are deferred** (owner's decision, P11.3). Until a host is chosen, a release is built
   with `bun run build` and shared by hand. Two checks wait for it: P11.3's (a release deploys from CI and an installed
   app updates through the reload prompt) and the P11 exit (the first friend installs the app).
2. **The repository rename and archiving Checquery are the owner's to do on GitHub** (P11.4). The package and docs
   already use the new name. CI runs under the new name once the repository is renamed.
3. **Some rule data is unverified** (`docs/rule-data.md`):
   - the 2026 IRS contribution limits and the gift exclusion, entered from the notices;
   - College Board out-of-state tuition, and room and board;
   - SC's conformity to the $20,000 K–12 cap.
4. **No support email in the app.** Help › About says to email the developer, without an address.
5. **The household's `.plens` file needs the owner's check:**
   - open it;
   - finish the Home checklist (roles, pay and retirement dates in Setup › Work, the budget for next year);
   - choose **Convert to goals** for its one-time expenses;
   - review the Goals page.
6. **The household's earlier exit steps (P3, P7, P8) are listed in the plan's status section.** They should be done
   before relying on the plan.
