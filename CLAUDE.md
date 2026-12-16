# CLAUDE.md

ProvisionLens: a household's ledger, budget, goals and long-range plan in one encrypted `.plens` file, as a
client-only SPA (installable, offline, no server). Specs: `docs/provisionlens-requirements.md` (requirement IDs like
FR-GOAL-3); plan and status: `docs/provisionlens-plan.md` (tasks P0.1 …). The retirement engine came from the
Social Security claiming model (ssmodel): its specs (`docs/requirements.md`, IDs like FR-SS-2) and plan
(`docs/plan.md`, tasks T0.1 …) still apply where cited. Releases: `docs/releasing.md`.

## Commands

- `bun run dev` — Vite dev server (runs under Bun)
- `bun test` — unit tests (`*.test.ts`)
- `bun run e2e` — Playwright, Chromium only: `test/e2e/*.e2e.ts` against the built app, and `test/browser/*.browser.ts`
  (browser-only store code in a worker, on its own Vite dev server)
- `bun run coverage` — unit tests with line and function coverage (`coverage/lcov.info`; Bun measures no branches)
- `bun run e2e:coverage` — the e2e tests with V8 coverage of the UI code, branches included, mapped to `src/`
  (`coverage/e2e/index.html`, see `test/e2e/coverage.ts`). E2e tests import `test` from `./coverage.ts`.
- `bun run typecheck` — `tsc -b` (TypeScript 7)
- `bun run lint` / `bun run format` — Biome
- Bun version is pinned in `mise.toml`. Never use npm/node directly.

## Layout

- `src/engine/` — pure TypeScript calculation engine. **No React/DOM imports.** Testable with `bun test`.
- `src/schema/` — Zod schemas (source of truth for input types) and a YAML reader for fixtures and scripts (the app
  keeps plans only in `.plens` files, and reads only the current plan schema version).
- `src/worker/` — engine worker pool and protocol; the store worker (`store.worker.ts`) and its protocol.
- `src/ledger/` — ledger domain ported from Checquery (Zod schemas, service interfaces). Amounts are integer cents.
- `src/store/` — storage, no React: driver interface (`bun:sqlite` in tests, SQLite WASM in the worker), change log,
  materialized store, `.plens` file handling (OPFS working copy, autosave, locks, backups).
- `src/state/` — Zustand store (scenarios, what-if overrides, undo/redo).
- `src/app/` — React UI. `src/components/ui/` is shadcn-generated; add with `bunx --bun shadcn@latest add <name>`.
- `src/samples/` — the eight synthetic sample households (seeded generator); `scripts/samples/` writes them as files.
- `src/help/` — help pages (Markdown, bundled), the glossary and the help registry.
- `data/rules/` — versioned rule tables (JSON) with `effectiveYear` and `sourceUrl`. Update via `docs/rule-data.md`.
- `test/` — unit tests mirroring `src/`, fixtures, reference engine, sample goldens (`test/samples`), e2e.
- `private/` — git-ignored real household data. Never commit it, never copy it into fixtures.

## Conventions

- Money: the ledger and budget use integer cents; the planning engine uses float64 dollars. They cross only in
  `src/engine/money/`. Round only where a rule requires it (SSA PIA to the dime, benefit down to the dollar) and for
  display.
- Engines read account roles, never account names or categories.
- Every page has a help page (`src/help/pages/<route>.md`) and every input a tooltip.
- Dates in the engine are month indices (`YearMonth`, months since year 0) unless a day matters.
- Rule constants come from `data/rules`, never inline literals in engine code.
- New rules get unit tests that cite their source (SSA/IRS/SC DOR URL or publication) in a comment.
- Formatting: Biome (2 spaces, single quotes, no semicolons, width 120).
- Commit per plan task: `P9.3: Flexible dates` (ssmodel's tasks were `T1.3: …`).
