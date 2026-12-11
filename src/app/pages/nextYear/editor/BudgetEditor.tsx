import { useCallback, useMemo, useRef, useState } from 'react'
import { toast } from 'sonner'
import { type BudgetView, useBudgetLines, useBudgetView } from '@/app/budget/budgetData.ts'
import {
  type BudgetRow,
  mainCents,
  patternFor,
  type QuickPattern,
  quickOf,
  quickPatterns,
  rowFromLine,
  splitTarget,
  targetOptions,
  toCents,
  toDollars,
  withMainCents,
} from '@/app/budget/budgetRows.ts'
import { DataGrid, type GridColumn } from '@/app/components/grid/DataGrid.tsx'
import { EditorTemplate } from '@/app/components/templates/templates.tsx'
import { runCommand, useAccounts, useCategories, useEditable, useVendors } from '@/app/ledger/ledgerData.ts'
import { genBdlnId } from '@/ledger/budget/BdlnId.ts'
import type { Budget } from '@/ledger/budget/Budget.ts'
import { patternSchema } from '@/ledger/budget/pattern.ts'
import { BudgetChecks } from './BudgetChecks.tsx'
import { CategorySummary } from './CategorySummary.tsx'
import { EstimatedTax } from './EstimatedTax.tsx'
import { PatternInspector } from './PatternInspector.tsx'

// The budget editor [FR-BUD-13, FR-BUD-14]: a grid of lines against months with year totals (Editor template), a
// pattern inspector for the selected line, and live checks of what's left over each month. Rows follow the category
// tree; a new row stays a draft until it has an account or category, then it's stored as a line. Every change goes
// through the store worker and can be undone [FR-LED-11].

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

let draftSeq = 0

export function BudgetEditor({ budget }: { budget: Budget }) {
  const lines = useBudgetLines(budget.id)
  const view = useBudgetView(budget, lines)
  const accounts = useAccounts()
  const categories = useCategories()
  const vendors = useVendors()
  const editable = useEditable() && budget.status !== 'closed'
  const options = useMemo(() => targetOptions(accounts, categories), [accounts, categories])
  const [drafts, setDrafts] = useState<BudgetRow[]>([])
  const [selected, setSelected] = useState<string | null>(null)

  const rows = useMemo(() => {
    const index = new Map(options.map((o, i) => [o.value, i]))
    const stored = lines.map(rowFromLine).sort((a, b) => (index.get(a.target) ?? 1e9) - (index.get(b.target) ?? 1e9))
    return [...stored, ...drafts]
  }, [lines, drafts, options])
  // Commands run one after another, in the order the grid's edits produced them.
  const queue = useRef(Promise.resolve())

  const save = (prev: BudgetRow | undefined, row: BudgetRow) => {
    const checked = patternSchema.safeParse(row.pattern)
    if (!checked.success) {
      toast.error(checked.error.issues[0]?.message ?? 'That pattern isn’t valid.')
      return
    }
    const target = splitTarget(row.target)
    if (!row.id) {
      return runCommand('budgetLines', 'createBudgetLine', {
        id: genBdlnId(),
        bdgtId: budget.id,
        ...target,
        ...(row.vndrId ? { vndrId: row.vndrId } : {}),
        description: row.description,
        pattern: row.pattern,
      } as never)
    }
    const patch: Record<string, unknown> = { id: row.id }
    if (prev?.target !== row.target)
      Object.assign(patch, { acctId: target.acctId ?? null, acctCtgId: target.acctCtgId ?? null })
    if (prev?.vndrId !== row.vndrId) patch.vndrId = row.vndrId ?? null
    if (prev?.description !== row.description) patch.description = row.description
    if (JSON.stringify(prev?.pattern) !== JSON.stringify(row.pattern)) patch.pattern = row.pattern
    if (prev?.rollover !== row.rollover) patch.rollover = row.rollover ?? false
    if (prev?.earmark !== row.earmark) patch.earmark = row.earmark ?? false
    if (Object.keys(patch).length > 1) return runCommand('budgetLines', 'patchBudgetLine', patch as never)
  }

  const onChange = (next: BudgetRow[]) => {
    const before = new Map(rows.map((r) => [r.key, r]))
    const kept = new Set(next.map((r) => r.key))
    const work: (() => unknown)[] = []
    for (const r of rows) {
      if (!kept.has(r.key) && r.id) work.push(() => runCommand('budgetLines', 'deleteBudgetLine', { id: r.id! }))
    }
    const stillDrafts: BudgetRow[] = []
    for (const r of next) {
      const prev = before.get(r.key)
      if (!r.id && !r.target) stillDrafts.push(r)
      else if (!prev || JSON.stringify(prev) !== JSON.stringify(r)) work.push(() => save(prev, r))
    }
    setDrafts(stillDrafts)
    queue.current = work.reduce<Promise<void>>((p, w) => p.then(async () => void (await w())), queue.current)
  }

  const columns = useColumns(budget.year, options, vendors, view)
  // The inspector follows the grid's active row; leaving the grid with the pointer keeps the selection.
  const rowsRef = useRef(rows)
  rowsRef.current = rows
  const onRow = useCallback((i: number | null) => {
    if (i !== null) setSelected(rowsRef.current[i]?.key ?? null)
  }, [])
  const row = rows.find((r) => r.key === selected && r.id)
  const live = new Set(options.map((o) => o.value))
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3">
      <BudgetChecks view={view} lines={lines} live={live} vendors={vendors} />
      <EstimatedTax budget={budget} view={view} />
      <EditorTemplate
        label={`${budget.year} budget lines`}
        editor={
          // The grid fills the height and scrolls inside, so its scroll bars stay on screen.
          <div className="flex h-full min-h-0 flex-col gap-3">
            <DataGrid
              fill
              label={`${budget.year} budget`}
              rows={rows}
              columns={columns}
              onChange={onChange}
              readOnly={!editable}
              newRow={(): BudgetRow => ({
                key: `draft-${++draftSeq}`,
                target: '',
                description: '',
                pattern: patternFor('monthly', budget.year),
              })}
              validateRow={(r): Record<string, string> =>
                !r.target
                  ? { target: 'Choose an account or category.' }
                  : !live.has(r.target)
                    ? { target: 'This account or category no longer exists.' }
                    : {}
              }
              dimRow={(r) => !r.id}
              highlightRow={row ? rows.indexOf(row) : undefined}
              onRowHover={onRow}
            />
            <div className="shrink-0">
              <CategorySummary view={view} lines={lines} />
            </div>
          </div>
        }
        inspector={
          row ? (
            <PatternInspector
              key={row.key}
              row={row}
              year={budget.year}
              profiles={budget.profiles ?? []}
              loan={options.find((o) => o.value === row.target)?.loan ?? false}
              readOnly={!editable}
              onChange={(next) => onChange(rows.map((r) => (r.key === next.key ? next : r)))}
            />
          ) : (
            <p className="text-muted-foreground text-xs">
              Select a line to edit its pattern: when its amounts fall and how large they are.
            </p>
          )
        }
      />
    </div>
  )
}

function useColumns(
  year: number,
  options: ReturnType<typeof targetOptions>,
  vendors: ReturnType<typeof useVendors>,
  view: BudgetView,
): GridColumn<BudgetRow>[] {
  return useMemo(() => {
    const month = (i: number): GridColumn<BudgetRow> => ({
      id: `m${i}`,
      header: MONTHS[i]!,
      type: 'currency',
      readOnly: true,
      width: 84,
      get: (r) => (r.id ? toDollars(view.expanded.byLine.get(r.id)?.[i] ?? 0) : undefined),
      set: (r) => r,
    })
    return [
      {
        id: 'target',
        header: 'Account',
        tip: 'The account or category this line budgets. A category line covers every account beneath it.',
        type: 'select',
        width: 260,
        options: options.map((o) => ({ value: o.value, label: o.label })),
        get: (r) => r.target || undefined,
        set: (r, v) => ({ ...r, target: (v as string | undefined) ?? '' }),
      },
      {
        id: 'vendor',
        header: 'Vendor',
        tip: 'Optional: only this vendor’s transactions count toward the line; the account’s others go to “other”.',
        type: 'select',
        width: 140,
        optional: true,
        options: vendors.map((v) => ({ value: v.id as string, label: v.name })),
        get: (r) => r.vndrId,
        set: (r, v) => ({ ...r, vndrId: (v as string | undefined) || undefined }),
      },
      {
        id: 'description',
        header: 'Description',
        tip: 'A note for yourself, such as “Electric, all-electric heat pump”.',
        type: 'text',
        width: 160,
        get: (r) => r.description,
        set: (r, v) => ({ ...r, description: String(v ?? '') }),
      },
      {
        id: 'pattern',
        header: 'Pattern',
        tip: 'When the amounts fall. Choose a common one here; the inspector edits the details.',
        type: 'select',
        width: 120,
        options: quickPatterns.map((q) => ({ value: q.value, label: q.label })),
        get: (r) => quickOf(r.pattern),
        set: (r, v) =>
          v === quickOf(r.pattern) || v === 'custom'
            ? r
            : { ...r, pattern: patternFor(v as QuickPattern, year, r.pattern) },
      },
      {
        id: 'amount',
        header: 'Amount',
        tip: 'Each occurrence’s amount, or the year’s total for seasonal and irregular lines.',
        type: 'currency',
        width: 100,
        optional: true,
        min: 0,
        get: (r) => toDollars(mainCents(r.pattern)),
        set: (r, v) => (v === undefined ? r : { ...r, pattern: withMainCents(r.pattern, toCents(v as number)) }),
      },
      {
        id: 'rate',
        header: 'Rate',
        tip: 'For a percentage line: the share of gross or net income, such as 10%.',
        type: 'percent',
        width: 70,
        optional: true,
        min: 0,
        max: 1,
        get: (r) => (r.pattern.kind === 'percentage' ? r.pattern.rate : undefined),
        set: (r, v) =>
          r.pattern.kind === 'percentage' && v !== undefined
            ? { ...r, pattern: { ...r.pattern, rate: v as number } }
            : r,
      },
      ...MONTHS.map((_, i) => month(i)),
      {
        id: 'year',
        header: 'Year',
        type: 'currency',
        readOnly: true,
        width: 96,
        get: (r) => (r.id ? toDollars((view.expanded.byLine.get(r.id) ?? []).reduce((s, v) => s + v, 0)) : undefined),
        set: (r) => r,
      },
    ]
  }, [year, options, vendors, view])
}
