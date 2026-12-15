# Code review, 2026-12-15

A review of the whole system at release 26.12.15 (about 71,000 lines of source and 35,000 of tests) for code quality,
data integrity, usability, algorithm correctness and security. The review read the storage, encryption and file code
closely, the federal tax and withdrawal code in the engine, the import, export and worker boundaries, and sampled the
UI. Two findings were confirmed by running code (marked **Confirmed**); the rest are from reading it, with the lines
named.

Severity: **High** can lose or expose household data, or gives materially wrong plan results for a common household.
**Medium** is wrong in some households or weakens a protection. **Low** is a narrow case, a convention, or a cleanup.

## Summary

| # | Finding | Area | Severity |
| --- | --- | --- | --- |
| S1 | Plaintext stays in the file after encryption is turned on | Security | High |
| C1 | No 10% additional tax on early traditional, 401(k) or Roth-earnings withdrawals | Correctness | High |
| D1 | Unsaved changes can be dropped silently when a save is refused | Data integrity | High |
| S2 | Old key wrappings stay in the file after a password change | Security | Medium |
| S3 | Any password is accepted, with no guidance on strength | Security, usability | Medium |
| C2 | NIIT, the senior deduction and the child tax credit use the IRMAA MAGI | Correctness | Medium |
| D2 | Backing up on hide can push older restore points out within a day | Data integrity | Medium |
| S4 | No Content-Security-Policy | Security | Medium |
| C3 | The withdrawal solver assumes net cash rises with withdrawals | Correctness | Medium |
| D3 | The plan has no history beyond the session's undo | Data integrity | Medium |
| S5 | Metadata outside the encryption | Security | Low |
| S6 | Opening an untrusted file: KDF parameters and schema are trusted | Security | Low |
| S7 | CSV exports don't neutralize formulas | Security | Low |
| C4 | Capital gains rates and the HSA penalty are inline literals | Correctness, conventions | Low |
| C5 | Smaller tax simplifications worth recording | Correctness | Low |
| Q1 | Swallowed errors | Code quality | Low |
| Q2 | Very large modules | Code quality | Low |
| Q3 | Type escapes | Code quality | Low |
| Q4 | Flaky end-to-end tests under load | Code quality | Low |
| Q5 | A stray doc comment | Code quality | Low |

What is in good shape is listed at the end.

---

## Security

### S1 Plaintext stays in the file after encryption is turned on — High, Confirmed

`turnEncryptionOn` (`src/store/ledger/encryptionSettings.ts`) rewrites every payload in place with
`ActionLog.rewritePayloads` (`src/store/actionLog/ActionLog.ts:219`) and `rewritePlanPayload`. SQLite puts the old
pages on its free list without clearing them, and the export (`sqlite3_js_db_export` in
`src/store/driver/wasmSqlite.ts:76`, `serialize` in tests) copies the whole database image, free pages included. The
file that autosave writes, and every backup, still holds plaintext from before encryption.

A probe created an unencrypted file with 200 account categories named with a marker, turned encryption on, and
exported it. The marker appeared 209 times before and **41 times after**. Turning encryption off leaves old ciphertext
behind in the same way, which matters less.

The same applies to deletions in general: the change log is append-only by design, so a deleted transaction stays in
the file (encrypted if the file is). That is intended for undo and history, but users may expect "delete" to remove
data from the file; the help should say so.

Fix: after a re-encryption (on, off, and the password change in S2), run `VACUUM` before the next save, or set
`PRAGMA secure_delete = ON` for the file's connection (it zeroes freed content at a small write cost). Add a unit
test like the probe: encrypt, export, and find no plaintext marker. Tell the user that backups made before
encryption are still plaintext, and offer to delete the rolling ones.

### S2 Old key wrappings stay in the file after a password change — Medium

`changePassword` (`src/store/actionLog/encryption/keys.ts`) overwrites `dek_pw` and `kdf_salt` in the meta table. The
old values can survive in free pages (as in S1), so someone holding the new file and the old password may still
unwrap the data key. A password change is usually made because the old one may be known, so this undermines it.
Replacing the recovery key has the same issue. Fix as S1 (`secure_delete` or `VACUUM`).

### S3 Any password is accepted, with no guidance on strength — Medium

`PlensDialogs.tsx:25` accepts any non-empty password. The KDF is scrypt with N = 2^15, r = 8
(`crypto.ts:16`), about 32 MB and well under a second per guess: fine for a long passphrase, weak for a short one
against offline guessing of a copied file or backup. Suggest a minimum (such as 10 characters), a strength meter
(zxcvbn-style, offline) that suggests a passphrase, and raising N to 2^17 for new files (the parameters are stored per
file, so old files keep working). Measure the unlock time on a slow laptop first.

### S4 No Content-Security-Policy — Medium

`public/_headers` sets `nosniff`, `X-Frame-Options`, `Referrer-Policy` and `Permissions-Policy`, but no CSP. The app
holds a decrypted household ledger in memory and needs no network once loaded, so a strict policy costs little and
stops a compromised dependency or an injection from sending data anywhere:

```
Content-Security-Policy: default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline';
  img-src 'self' data: blob:; connect-src 'self'; worker-src 'self' blob:; object-src 'none'; base-uri 'none';
  frame-ancestors 'none'; form-action 'none'
```

Verify against the SQLite WASM worker and the service worker in a preview deploy; Recharts and shadcn need inline
styles. The only `dangerouslySetInnerHTML` (`src/components/ui/chart.tsx`) is unused by the app.

### S5 Metadata outside the encryption — Low

Payloads are encrypted, but the `actions` table keeps `action_type`, the HLC (a timestamp) and each entity's id in
the clear, and the lookup tables group actions by entity. The meta table keeps the lease (device names and times) and
`open_by`. Someone with the file learns how many transactions, accounts and vendors there are, when each was changed,
and the computer names, though no names or amounts. This is a reasonable trade for the design; the help's
encryption page should state it.

### S6 Opening an untrusted file — Low

- `kdf_params` is read from the file and passed to scrypt unchecked (`keys.ts:122`, `:127`): a crafted file with a
  huge N hangs the store worker or exhausts memory. Bound N, r and p to known values.
- A `.plens` file is a SQLite database and may carry triggers or views. The app runs its own SQL against it in the
  WASM sandbox, so the harm is limited to corrupting what it reads, but `PRAGMA trusted_schema = OFF` and a check that
  no unexpected triggers exist would close it.

### S7 CSV exports don't neutralize formulas — Low

`src/ledger/reports/csv.ts:8` and `src/app/views/results/yearTable.ts:482` quote fields but leave a leading `=`, `+`,
`-` or `@` alone. Vendor names and descriptions come from bank imports, so a cell such as `=HYPERLINK(...)` becomes a
live formula when the CSV is opened in a spreadsheet. Prefix text cells starting with one of those characters with
`'` (amounts are written by `csvCents` and stay numeric). The yearTable escaper also misses `\r`.

---

## Algorithm correctness

### C1 No 10% additional tax on early retirement withdrawals — High

In the simulation, `penaltyRate` (`src/engine/sim/path.ts:1062`) is 20% for an HSA before 65, the IRC 72(q) rate for
a deferred annuity, and **0 for every other kind**. A traditional IRA or 401(k) drawn before 59½ pays no 10%
additional tax (IRC 72(t)), and a Roth's earnings drawn early aren't taxed or penalized at all (the plan doesn't track
Roth contribution basis). The independence goal's bridge check (`src/engine/goals/independence.ts:15`) knows about
59½, but the paths themselves don't, so an early retiree's results are too optimistic: a $60,000 traditional
withdrawal at 52 misses $6,000 of tax that year.

Fix: apply the 10% to traditional and employer-plan withdrawals before 59½, with the exceptions that matter for
planning: separation from service in or after the year of 55 for the employer plan (the Rule of 55; 50 for public
safety), substantially equal periodic payments if the plan uses them, and death or disability. For Roth IRAs, track
contribution basis (and the conversion five-year clocks, or simplify to "contributions first"), and tax and penalize
earnings drawn before 59½. The withdrawal order should then prefer penalty-free sources before 59½, which the solver
already does by cost if `penaltyRate` is set. Add tests citing IRC 72(t) and Pub. 590-B, and a worked example in
`docs/worked-examples.md`.

### C2 Three tax items use the IRMAA MAGI — Medium, Confirmed

`federal.ts:198` sets `magi = agi + taxExemptInterest`, the MAGI for IRMAA, and uses it for:

- **NIIT** (`:235`): IRC 1411(d) MAGI is AGI plus the foreign earned income exclusion, not tax-exempt interest;
- **the senior deduction** (`:199`): P.L. 119-21 sec. 70103 uses AGI plus the sec. 911, 931 and 933 exclusions;
- **the child tax credit** (`:242`): IRC 24(b)(1), the same.

Confirmed: married filing jointly with $220,000 ordinary income and $20,000 of long-term gains (AGI $240,000) pays
NIIT of $0; adding $30,000 of municipal bond interest makes it **$760**, though the true NIIT MAGI is still $240,000.
Households with municipal bonds near the $250,000 threshold, or near the senior deduction's or child credit's
phase-outs, pay too much in the plan.

Fix: keep `magi` (IRMAA) and add `taxMagi = agi` (no foreign exclusions are modeled) for these three; the premium tax
credit already builds its own MAGI correctly. Unit tests with municipal interest for each.

### C3 The withdrawal solver assumes net cash rises with withdrawals — Medium

`src/engine/withdraw/solver.ts:4`: "Net cash is increasing in the total withdrawal G (marginal tax < 100%)". The
premium tax credit breaks that within a year: with the enhanced credits expired after 2025, the credit falls to zero
at 400% of the poverty line, so one more dollar of withdrawal can cost thousands. Regula falsi then converges to a
point near the cliff and the $1 tolerance may not hold; IRMAA's tiers are two years lagged and don't affect the same
year. Fix: detect a non-monotone step (net cash falls as G rises) and either search the two sides of the cliff and
take the cheaper solution, or cap withdrawals at the cliff when spending can be met from other sources. Add a test on
a marketplace household just over 400% FPL.

### C4 Inline rule constants — Low

Against the convention that rule constants come from `data/rules`: the 15% and 20% capital gains rates
(`federal.ts:232`), the HSA's 20% and 65 (`path.ts:1063`), and the 50% and 85% of Pub. 915 (`federal.ts:112`, `:113`).
The capital gains rates also don't follow the future-tax rate shift that the ordinary brackets get (`bracketTop`'s
`rateShift`), so a "higher future taxes" scenario raises ordinary rates only. Move them to `federalTax.json`.

### C5 Simplifications worth recording — Low

Each is a reasonable choice; the help or the requirements should say so where they don't yet:

- capital losses are ignored, including the $3,000 a year against ordinary income and carryforwards (`federal.ts`);
- no alternative minimum tax (large ISO exercises and some high-SALT itemizers are affected);
- qualifying surviving spouse status isn't modeled (`filingStatus.ts`); a survivor with a dependent child files head
  of household, which costs tax for two years;
- payroll tax: no $400 minimum for SE tax, and Section 125 deductions larger than wages make `w` negative
  (`payroll.ts`), which would subtract tax (guard with `Math.max(0, …)`);
- 65 at year end uses `y - birthYear >= 65`; the IRS treats someone born on January 1 as 65 the day before (an edge
  case, but cheap to match).

---

## Data integrity

### D1 Unsaved changes can be dropped silently when a save is refused — High

`onSaveRefused` (`src/app/files/plensFile.ts:535`) exports this computer's unsaved changes and saves them as a rolling
backup with `.catch(() => undefined)`, then demotes the working copy with `keepWorkingCopy: false` and tells the user
the changes were set aside. If the OPFS write fails (quota, a storage error), the changes are discarded and the
message is wrong. Fix: if the backup fails, keep the working copy, offer **Save my changes as a copy…** at once with
the exported bytes already in memory, and say plainly what happened. A unit test with a failing backup writer.

### D2 Backing up on hide can push out older restore points — Medium

Release 26.12.14.18.12 backs up when the app is hidden after a change (`backUpOnHide`, `plensFile.ts:1189`). The
browser keeps the last 10 rolling backups (`rollingKept`, `src/store/file/backup.ts:8`), so a day of switching between
apps while editing can replace every backup from earlier days. The folder backup is once a day and unaffected. Fix:
keep the newest few plus one per day for the last week or two (as the folder's pruning does), or back up on hide only
when the last rolling backup is more than an hour old.

### D3 The plan has no history beyond the session's undo — Medium

The ledger has an append-only change log; the plan document is one row replaced on every edit (`writePlan`,
`src/store/plan/planDocument.ts`). Undo works within the session, but a mistaken plan edit found the next day can be
recovered only from a backup, which also rolls back the ledger. Options: keep the last N plan versions in a table
(small: tens of kilobytes each), with a **Plan history** list to restore one, or log plan patches.

### What's sound

Commands are validated with the domain's Zod schemas in the worker (`session.ts`), transactions must balance
(`Entries.ts`), and `ledgerRules.ts` keeps references whole (no deleting a used vendor, category or account, no
moving a category inside itself, closed budgets refuse changes). Plan writes are validated before storing. Saves go
through `createWritable`, which swaps the file in on close, and a failed write aborts and retries. Single-writer
leases, the wake hold (P18.6) and the conflict-copy check protect the shared-folder case; the encryption-setting
changes run in one exclusive transaction each.

---

## Usability

- **Password strength** (S3): there is no guidance at all when choosing the password that protects everything.
- **Encryption's limits** (S1, S5): the help should say what encryption does not hide, that deleting keeps history in
  the file, and that backups from before encryption stay readable.
- **Error messages**: several failures are swallowed (Q1). Where a user's data is involved (backups, set-aside
  changes, reload after a conflict) the app should say what failed.
- **Restore points** (D2, D3): restoring is all or nothing, from a whole-file backup.
- Strengths: keyboard-first entry, a help page for every page and a tooltip for every input (both tested), a
  keyboard-focus test across every page, plain-language messages, names in place of "Person 1"/"Person 2".

---

## Code quality

### Q1 Swallowed errors — Low

49 places catch and discard an error. Most are right (a cleanup that may fail, a probe that returns null), but the
ones that touch user data should at least log to the diagnostics buffer that **Copy diagnostics** reads:
`plensFile.ts` lines 354–355 (reload after a change on disk), 410, 535 (D1), 869 and 879 (release and backup on
hand-over), and `backup.ts:22`.

### Q2 Very large modules — Low

`GoalDetailPage.tsx` (2,145 lines), `path.ts` (1,659), `schema/model.ts` (1,574), `catalog.ts` (1,396),
`plensFile.ts` (1,321) and `IncomePanel.tsx` (891). `path.ts` holds the whole year loop, which makes rules like C1
hard to place and test alone; pulling the per-year tax assembly and the solver-account setup into functions would
let them be unit tested. `plensFile.ts` mixes the session state machine, sharing, backups and dialogs; splitting
sharing (`share.ts`) and backups (`backups.ts`) out would help.

### Q3 Type escapes — Low

66 `as never` casts, mostly at the store protocol boundary (`commands as never`, `{} as never`), and 18
`biome-ignore`s. A typed command map for `commandBatch` and `query` would remove most of the casts and catch a wrong
method name at compile time.

### Q4 Flaky end-to-end tests — Low

Under the full suite's load, `charts.e2e.ts` failed in three runs on 2026-12-14 and 2026-12-15 (fixed by longer waits
in 284530d), and the report speed test's 500 ms budget (Tax Summary at 515 ms) is close to its margin. The speed test
could take the median of three renders.

### Q5 A stray doc comment — Low

`plensFile.ts:1164`: "Copies the file to the rolling OPFS backups…" now sits above `backedUpVersion` rather than
`backUp`, left there by the backup-on-hide change. Move it down.

---

## Suggested order

1. S1 and S2 (`secure_delete` or `VACUUM`, with the probe as a test), and D1.
2. C1 (the early-withdrawal tax), then C2 (MAGI).
3. S3 (password guidance), S4 (CSP), D2 (backup retention).
4. C3, D3, then the Low items as the code is next touched.
