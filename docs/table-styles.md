# Table styles: inventory and proposal

**Status: proposed** (2026-12-04). Nothing here is built yet.

## Issue

Tables look different from page to page. The headings may be light grey text, grey text on a grey band, or blue text
on a grey band. Some headings have tooltips; some are bold, some aren't, and some are blank. Some tables have an outer
border, with one of three corner radii, and some have none. Some have lines between columns. Text is 11, 12 or 14 px,
and numbers are monospaced in some tables and proportional in others.

Different styles are fine when they serve a purpose: reports should be quiet and print well, and data entry should
show what can be edited. Today, though, the variety follows who wrote each table, not what the table is for.

## Inventory

About 30 tables, built from three shared components and about 20 hand-written `<table>`s. "Frame" is the outer border
and its corner radius: `rounded` is 4 px, `rounded-md` 6 px, `rounded-lg` 8 px. "Heading" is the heading row's
background, color and weight. Weights marked *bold (default)* come from the browser's default for `<th>`, not from a
choice.

### Shared components

| Component | Used by | Frame | Heading | Tips | Column lines | Row lines | Text | Numbers | Blank headings |
|---|---|---|---|---|---|---|---|---|---|
| `DataGrid` (`components/grid`) | Setup's plan grids (Family, Work, Projected earnings, Earnings history, Social Security, Investment accounts, Inheritances, Income, Expenses, Debts), Next Year's budget editor, both Results pages, the Console's detail strip, a goal's settings | `rounded-md` border | grey band, **blue**, medium | yes, when the column has one (most Setup grids do) | yes | yes | 12 px | **monospace** | row actions (screen-reader label only) |
| `ReportTable` (`components/report`) | Balance Sheet, Income Statement, the income and expense reports, the ledger lists, Tax Summary, Cash Flow, Spending | none | none, light grey, normal | no | no | hairline | 14 px; headings 12 px | proportional, tabular | the account column (screen-reader label only) |
| `DataTable` (`components/report`) | Investment Change, Money Flow, Spending's table, This Year's forecast and cash flow, Next Year's reports, estimated tax | none | none, light grey, normal | no | no | hairline | 14 px; headings 12 px | proportional, tabular | none |
| `RegisterTemplate` frame + hand-written table | one account's register | `rounded` border | white band, light grey, normal | no (the open editor's headings have them) | no | yes | 14 px; headings 12 px | proportional, tabular | the pencil column (fully blank) |

### Hand-written tables

| Table | Page | Frame | Heading | Tips | Column lines | Row lines | Text | Numbers | Blank headings |
|---|---|---|---|---|---|---|---|---|---|
| Transaction search results | Past › Transaction search | `rounded` (RegisterTemplate) | **grey band, dark text**, normal | no | no | no | 14 px; headings 12 px | proportional | none |
| Registers list | Past › Registers | none | no heading row | — | no | top line per row | 14 px | proportional, tabular | — |
| Primary accounts | Past overview | none | no heading row | — | no | top line per row | 14 px | proportional, tabular | — |
| Income Log, Expense Log, Balance checks | Past | none | none, light grey, normal | no | no | top line per row | 14 px; headings 12 px | proportional, tabular | none |
| Import preview | Past › Import | none | none, light grey, normal | no | no | yes | 14 px; headings 12 px | proportional, tabular | none |
| Role map | Setup › Role map | none | none, light grey, normal; group rows medium | no | no | heading line only | 14 px | — | none |
| Vendors list | Setup › Vendors | none (ListTreeTemplate) | none, light grey, normal | no | no | no | 14 px; headings 12 px | — | none |
| Goal list | Goals | `rounded-lg` card | **faint grey band**, light grey, *bold (default)* | no | no | top line per row | 12 px | **monospace** | none |
| Goal detail: dates checked, bunching | a goal's page | `rounded-md` card | none, light grey, *bold (default)* | no | no | no | 12 px | **monospace** | none |
| Debt payoff: strategies, amortization | Building Years › Debt payoff | `rounded-md` card | none, light grey, *bold (default)* | no | no | no | 12 px | **monospace** | none |
| Contributions and limits; Self-employment | Building Years › Saving and limits | `rounded-lg` card | none, light grey, *bold (default)* | no | no | no | 12 px | **monospace** | none |
| Rent vs. buy sensitivity | Building Years › Rent vs. buy | `rounded-lg` card | none, light grey, *bold (default)* | no | no | no | 12 px | **monospace** | none |
| Earliest retirement | Building Years › Earliest retirement | none | none, light grey, *bold (default)* | no | no | no | 12 px | **monospace** | none |
| Compare | Retiring Years › Compare | none | none; row names light grey, scenario names medium | no | no | top line per row | 12 px | **monospace** | the top-left cell |
| Budget checks: left over by month | Next Year's budget editor | none | none, light grey, normal | no | no | total line | 12 px | proportional, tabular | the first column |
| Budget by category | Next Year's budget editor | none | none, light grey, normal | no | no | total line | 14 px | proportional, tabular | the first column |
| A chart's data ("show as table") | every chart | `rounded-md` border | grey band, light grey, medium | no | no | no | **11 px** | **monospace** | none |
| Explain a number | the Explain dialog | none (a dialog) | no heading row; sections captioned | — | no | top line per row | 12 px | **monospace** | — |

Two table-like layouts aren't `<table>`s: the account tree on Setup › Accounts and categories (a heading row of light
grey, medium text over a bottom line) and the open register editor's lines. Both follow the same rules below.

### The variations, counted

- **Heading band:** none (most), grey (`DataGrid`, chart data, transaction search), faint grey (goal list), white
  (register). None is blue: `DataGrid`'s headings are blue *text* on a grey band, which may be what looks like a blue
  heading.
- **Heading color:** light grey (most), blue (`DataGrid`), dark (transaction search).
- **Heading weight:** normal (reports, ledger lists), medium (`DataGrid`, chart data, Compare), bold by browser default
  (the Building and Goals tables).
- **Tooltips:** only `DataGrid`, and the open register editor.
- **Frame:** none (reports, ledger lists, small tables), `rounded` (register, transaction search), `rounded-md`
  (`DataGrid`, chart data), or the card around the table at `rounded-md` or `rounded-lg`.
- **Column lines:** only `DataGrid`.
- **Text:** 14 px (reports, ledger, setup lists), 12 px (grids, small tables), 11 px (chart data).
- **Numbers:** proportional with tabular figures (ledger, reports) or monospace (grids, Building, Goals, Compare,
  Explain, chart data). This is the "font difference".
- **Blank headings:** the pencil column (visibly blank), the report account column, the row-actions column and the
  budget tables' first column (blank but labelled for screen readers).

## Proposal: three styles, each for a purpose

| Style | Purpose | Tables |
|---|---|---|
| **Report** | read-only figures that print, quiet and monochrome | `ReportTable`, `DataTable`, the ledger lists (registers, primary accounts, logs, balance checks, import preview, role map, vendors), the budget summaries, Compare, Explain, a chart's data |
| **Compact report** | the same at 12 px, for tables inside cards, side panels and dialogs | the Building Years and Goals tables, the budget checks, Explain, a chart's data |
| **Entry** | where you type or pick, colorful and framed | `DataGrid` (cell editing: Setup's grids, the budget editor), the register and transaction search (row editing). Both Results pages use `DataGrid` and keep its look, since they share the component and can be very wide. |

### The rules

| | Report and compact report | Entry |
|---|---|---|
| Frame | none (the page or card is the frame) | 1 px border, `rounded-md` (6 px) |
| Heading row | no band; a 1 px line under it; sticky when the table scrolls | grey band (`bg-muted`); sticky |
| Heading text | 12 px, medium weight, light grey | 12 px, medium weight, **blue** (the brand color, like labels) |
| Heading tooltips | on any heading that isn't self-evident | on every column of data |
| Column lines | none | in cell grids (`DataGrid`); none in row lists (register, search) |
| Row lines | hairline (`border-border/50`); totals get a 2 px top line and semibold text | 1 px |
| Body text | 14 px (compact: 12 px) | 14 px in the register and search; 12 px in `DataGrid` (dense) |
| Numbers | proportional with tabular figures, right-aligned | the same |
| Font | the app's one sans font; no monospace | the same |
| Selection and editing | none | the light blue "track" color for the selected row; the editor's tint |
| Print | black on white, every row | not printed (an entry screen) |

- **No visibly blank headings.** Every column with data has a visible heading. A column of icons only (the register's
  pencil, row actions, expand chevrons) keeps a blank heading, but labelled for screen readers ("Edit", "Row
  actions").
- **The report's account column gets a visible heading** ("Account"). See decision 2.
- **Bold comes from a choice, never from the browser's default.** Headings are medium; totals and section headings are
  semibold.
- **Cards and frames are separate things.** A table inside a card has no frame of its own. Cards stay `rounded-lg`,
  and entry frames are `rounded-md`.

### How it's built

- **One module of class names,** `src/app/components/table/tableStyles.ts`: for example `REPORT_TABLE`,
  `REPORT_HEAD`, `REPORT_ROW`, `TOTAL_ROW`, `ENTRY_FRAME`, `ENTRY_HEAD` and `NUM`. Every table uses these instead
  of its own classes.
- **A `TableHeading` helper:** it renders a heading with its tooltip, or a screen-reader-only label for an icon column.
- **A `CompactTable` component** for the small tables in cards, which are hand-written today.
- **`DataGrid`, `ReportTable` and `DataTable` adopt the module.** The hand-written tables move to one of the three
  components where they fit (the ledger lists into `DataTable`, the Building and Goals tables into `CompactTable`),
  or else use the classes directly.

## Decisions to make

1. **Monospace numbers.** Proposed: drop them everywhere and use the sans font with tabular figures, which lines up
   digits just as well and reads better next to text. The alternative keeps monospace in `DataGrid` only.
2. **The report account column.** Proposed: show "Account" as its heading. The alternative keeps it blank, as
   printed statements often do.
3. **Transaction search.** Proposed: entry style, since each row opens a register to edit. The alternative is report
   style, since the search results themselves are read-only.
4. **Results and the Console's detail strip.** Proposed: keep `DataGrid`'s entry look, since the component is shared.
   The alternative gives `DataGrid` a read-only variant in report style.

## Tasks (if accepted)

- **T1 Style module and helpers.** `tableStyles.ts`, `TableHeading` and `CompactTable`, with unit tests for the
  heading helper's labels.
- **T2 Report tables.** `ReportTable`, `DataTable`, the ledger lists, the budget summaries, Compare, Explain and chart
  data. Check printing on the statements.
- **T3 Compact tables.** The Building Years and Goals tables move to `CompactTable`.
- **T4 Entry tables.** `DataGrid`, the register and transaction search: one frame radius, blue headings, a labelled
  pencil column.
- **T5 Audit.** An e2e check over every page that no `<th>` is visibly blank unless it's an icon column, and that no
  table uses `font-mono`; accessibility (contrast) on both themes; screenshots of each style for the plan.
