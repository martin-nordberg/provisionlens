# Rule data upkeep

Rule tables live in `data/rules/*.json` [NFR-ARCH-4, FR-DATA-1]. Each file records its sources. Engine code reads
them only through `src/engine/rules/tables.ts`. Years after the latest table are projected with simulated
inflation and reported in the warnings panel [FR-DATA-2].

After any update, run `bun test test/engine/rules`. The SSA tests cross-check the wage index (AWI) against the
published bend points and taxable maximums, so a mistyped AWI value fails the tests.

## Annual checklist

This is also the yearly release checklist [FR-PRD-3, D: OQ-PRD-3]: a release with the new year's tables should ship
by mid-January (see `docs/releasing.md`). A table that's late is projected from last year's with a warning in the app,
and the status bar shows each table's year.

| When | Publisher | What to update | File |
|---|---|---|---|
| Mid-October | SSA COLA fact sheet + Federal Register notice | Next year's COLA, the latest AWI value, taxable maximum, earnings-test limits; check bend points (computed from AWI) | `ssa.json` |
| October–November | IRS Rev. Proc. (inflation adjustments) | Brackets (MFJ, single), standard deduction, additional 65+ amount, LTCG thresholds | `federalTax.json` (add a year key) |
| October–November | IRS Notice (retirement plan limits) + Rev. Proc. (HSA limits, usually May) | Elective deferral, catch-ups (50+, 60–63), 415(c), Roth catch-up wage threshold, IRA limit and catch-up, Roth IRA and traditional IRA deduction phase-outs, HSA self and family limits | `irs/limits.json` (add a year key) |
| October–November | College Board, Trends in College Pricing (Table CP-1) | Average tuition and fees and room and board: public in-state, public out-of-state, private nonprofit | `college/costs.json` (replace the presets, set `tableYear`) |
| Law changes | Congress / SC DOR | 529 K–12 tuition cap ($20,000 from 2026, P.L. 119-21); whether SC conforms | `irs/education529.json` |
| October–November | IRS Rev. Proc. (inflation adjustments) | Gift tax annual exclusion | `irs/giftTax.json` (add a year key) |
| November | CMS | Part B standard premium, Part D base beneficiary premium, IRMAA thresholds and amounts | `medicare.json` (add a year key) |
| December–January | SC DOR (SC1040 instructions) | Rate schedule (rates may fall under Act 110 triggers), SCIAD amounts and phase-out, retirement and age-65 deductions | `states/sc.json` (add a year key) |
| December–January | Each state without an income tax | Confirm it still has none, and whether it levies personal property tax on vehicles | `states/noIncomeTax.json` |
| Spring | SSA Trustees Report | Depletion dates and payable percentages for the presets; new period life table | `ssa.json` `trusteesPresets`, `lifeTable.json` |
| January | Damodaran (NYU Stern) + BLS CPI-U | Append last year's S&P 500, T-bill, 10-year Treasury returns and Dec/Dec CPI-U to `data/history/us-annual.csv`, then run `bun scripts/genHistory.ts` | `data/history/us-annual.csv` |
| As needed | IRS Pub 590-B | Life expectancy tables (changed in 2022 only) and RMD ages | `rmd.json` |
| Law changes | Congress / SC General Assembly | Senior deduction (2025–2028), NIIT, SS taxation thresholds (unindexed) | `federalTax.json` `unindexed` |
| Law changes | Congress / SC General Assembly | Non-qualified annuities: the 59½ age and 10% additional tax (IRC 72(q)), gains first (72(e)); whether SC's retirement deduction (12-6-1170) starts covering them | `irs/annuities.json` |
| Law changes | Congress | Early distributions: the 59½ age, the 10% additional tax and the separation-at-55 exception (IRC 72(t)) | `irs/earlyDistributions.json` |
| Law changes | Congress (P.L. 119-21 and later) | Itemized deductions: SALT cap and MAGI threshold by year (2025–2029; $10,000 from 2030), phase-down rate and floor, $750,000 mortgage-debt limit, 7.5% medical floor, 0.5% charitable floor, 2/37 top-bracket limit | `federalTax.json` `unindexed.itemized` |

## Status (2026-11-04)

- SSA: complete for 2027 (COLA 3.6%, AWI 2025 = 72,800.33, taxable maximum $192,300, earnings test $25,560 / $67,920).
- IRS: 2026 is the latest. 2027 had not been published as of this date; projected.
- College costs (2026-12-01): in-state and private tuition for 2025-26 checked against the College Board's 2025
  highlights; out-of-state tuition and room and board are unverified estimates until checked against Table CP-1.
- 529 K–12 cap: $10,000 through 2025 (SC DOR IL #20-14), $20,000 from 2026 per P.L. 119-21; SC DOR hasn't yet
  confirmed it conforms to the higher cap.
- CMS: 2026 is the latest. 2027 premiums are expected mid-November 2026; projected until then.
- SC: 2026 rates and SCIAD verified against the ratified Act 110 text (H.4216). The retirement (§12-6-1170),
  age-65, Social Security (§12-6-1120) and capital gain (§12-6-1150) provisions use existing law that Act 110 did
  not amend. Confirm them against the 2026 SC1040 instructions when they are published.
- Life table: SSA 2022 period table (2025 Trustees Report), transcribed via Open Social Security. ssa.gov blocks
  automated downloads, so check spot values by hand against https://www.ssa.gov/oact/STATS/table4c6.html.
