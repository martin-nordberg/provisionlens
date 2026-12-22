// Table styles [FR-UI-28, D: OQ-UI-17]: three, each for a purpose (docs/table-styles.md).
// - Report: read-only figures that print. Monochrome, no frame (the page or card is the frame), light grey headings
//   over one line, hairline rows, totals with a heavier line.
// - Compact report: the same at 12 px, for tables inside cards, side panels and dialogs.
// - Entry: where you type or pick. Framed, blue headings on a grey band (with tooltips), column lines in cell grids.
// Every table uses the app's one sans font, with tabular figures for numbers; bold only where chosen (totals).

export type TableStyle = 'report' | 'compact' | 'entry'

/** Numbers: right-aligned, with digits that line up. */
export const NUM = 'text-right tabular-nums'

/**
 * Report cells space columns apart on one side: a number's on its left, text's on its right. A text column right after
 * a number column would touch it, so it takes the same space on its left (ui issues 2026-12-16).
 */
const NUM_CELL = 'cell-num'
const AFTER_NUM = { report: '[.cell-num+&]:pl-4', compact: '[.cell-num+&]:pl-3' } as const

/** The `<table>` element. */
export const TABLE: Record<TableStyle, string> = {
  report: 'w-full text-sm',
  compact: 'w-fit text-xs',
  entry: 'w-full border-collapse text-sm',
}

/** The `<thead>`: sticky when the table scrolls; entry tables put their headings on a grey band. */
export const HEAD: Record<TableStyle, string> = {
  report: 'sticky top-0 bg-background',
  compact: '',
  entry: 'sticky top-0 z-10 bg-muted',
}

/** The heading row: one line under it. */
export const HEAD_ROW = 'border-b'

/** A heading cell, by style; numbers' headings are right-aligned. */
export function thClass(style: TableStyle, num = false): string {
  const align = num ? 'text-right' : 'text-left'
  switch (style) {
    case 'report':
      return `py-1 ${num ? `pl-4 ${NUM_CELL}` : `pr-4 ${AFTER_NUM.report}`} ${align} font-medium text-muted-foreground text-xs`
    case 'compact':
      return `py-0.5 ${num ? `pl-3 ${NUM_CELL}` : `pr-3 ${AFTER_NUM.compact}`} ${align} font-medium text-muted-foreground`
    case 'entry':
      return `px-2 py-1 ${align} font-medium text-brand text-xs`
  }
}

/** A body row: hairline rows in reports, a full line in entry tables. */
export const ROW: Record<TableStyle, string> = {
  report: 'border-b border-border/50',
  compact: 'border-b border-border/50',
  entry: 'border-b',
}

/** A body cell's padding, by style (add NUM for numbers). */
export function tdClass(style: TableStyle, num = false): string {
  switch (style) {
    case 'report':
      return `py-0.5 ${num ? `pl-4 ${NUM_CELL} ${NUM}` : `pr-4 ${AFTER_NUM.report} text-left`}`
    case 'compact':
      return `py-0.5 ${num ? `pl-3 ${NUM_CELL} ${NUM}` : `pr-3 ${AFTER_NUM.compact} text-left`}`
    case 'entry':
      return `px-2 py-1 ${num ? NUM : ''}`.trim()
  }
}

/** A total row: a heavier line above, semibold. */
export const TOTAL_ROW = 'border-t-2 font-semibold'

/** An entry table's frame (the register's, the grid's): one border, one radius. */
export const ENTRY_FRAME = 'overflow-auto rounded-md border'
