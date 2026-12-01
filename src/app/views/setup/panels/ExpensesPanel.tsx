import { Field, FieldRow, Panel, SwitchField } from '@/app/components/fields.tsx'
import { DataGrid, type GridColumn } from '@/app/components/grid/DataGrid.tsx'
import { TIPS } from '@/app/tips.ts'
import type { ExpenseItemT } from '@/schema/model.ts'
import { useDocument } from '@/state/documentStore.ts'
import { updateScenario, useActiveScenario, useBudgetPlanFor, useFile } from '@/state/scenario.ts'
import { includedColumn, isExcluded } from './includedColumn.ts'

const indexingOptions = [
  { value: 'inflation', label: 'Inflation' },
  { value: 'none', label: 'None (nominal)' },
  { value: 'medical', label: 'Medical inflation' },
  { value: 'fixed', label: 'Fixed rate' },
]

const columns: GridColumn<ExpenseItemT>[] = [
  {
    id: 'label',
    header: 'Label',
    tip: TIPS['expenseItems.label'],
    type: 'text',
    width: 140,
    get: (r) => r.label,
    set: (r, v) => ({ ...r, label: v as string }),
  },
  {
    id: 'annual',
    header: 'Annual (base-date $)',
    tip: TIPS['expenseItems.annual'],
    type: 'currency',
    width: 130,
    min: 0,
    get: (r) => r.annual,
    set: (r, v) => ({ ...r, annual: v as number }),
  },
  {
    id: 'start',
    header: 'Start',
    tip: TIPS['expenseItems.start'],
    type: 'yearMonth',
    width: 90,
    get: (r) => r.start,
    set: (r, v) => ({ ...r, start: v as string }),
  },
  {
    id: 'end',
    header: 'End',
    tip: TIPS['expenseItems.end'],
    type: 'yearMonth',
    width: 90,
    optional: true,
    get: (r) => r.end,
    set: (r, v) => ({ ...r, end: v as string | undefined }),
  },
  {
    id: 'indexing',
    header: 'Indexing',
    tip: TIPS['expenseItems.indexing'],
    type: 'select',
    width: 130,
    options: indexingOptions,
    get: (r) => (typeof r.indexing === 'number' ? 'fixed' : r.indexing),
    set: (r, v) => ({
      ...r,
      indexing: v === 'fixed' ? (typeof r.indexing === 'number' ? r.indexing : 0.03) : (v as 'inflation'),
    }),
  },
  {
    id: 'rate',
    header: 'Fixed rate',
    tip: TIPS['expenseItems.rate'],
    type: 'percent',
    width: 80,
    optional: true,
    get: (r) => (typeof r.indexing === 'number' ? r.indexing : undefined),
    set: (r, v) => (typeof r.indexing === 'number' && typeof v === 'number' ? { ...r, indexing: v } : r),
  },
  {
    id: 'oneTime',
    header: 'One-time',
    tip: TIPS['expenseItems.oneTime'],
    type: 'boolean',
    width: 70,
    get: (r) => r.oneTime,
    set: (r, v) => ({ ...r, oneTime: v as boolean }),
  },
  {
    id: 'perPerson',
    header: 'Per person',
    tip: TIPS['expenseItems.perPerson'],
    type: 'boolean',
    width: 80,
    get: (r) => r.perPerson,
    set: (r, v) => ({ ...r, perPerson: v as boolean }),
  },
  {
    // Itemized deduction [FR-TAX-6]: charitable gifts above 0.5% of AGI, medical costs above 7.5% of AGI.
    id: 'deductible',
    header: 'Tax-deductible',
    tip: TIPS['expenseItems.deductible'],
    type: 'select',
    width: 110,
    options: [
      { value: 'none', label: 'No' },
      { value: 'charity', label: 'Charity' },
      { value: 'medical', label: 'Medical' },
    ],
    get: (r) => r.deductible ?? 'none',
    set: (r, v) => ({ ...r, deductible: v === 'none' ? undefined : (v as 'charity' | 'medical') }),
  },
  includedColumn(TIPS['expenseItems.included']),
]

export function ExpensesPanel() {
  const s = useActiveScenario()
  const file = useFile()
  const fromPlens = useDocument((d) => d.source === 'plens')
  if (!s || !file) return null
  const newRow = (): ExpenseItemT => ({
    label: 'New expense',
    annual: 0,
    start: file.household.baseDate,
    indexing: 'inflation',
    oneTime: false,
    perPerson: false,
    included: true,
  })
  return (
    <Panel
      title="Expenses"
      description="After-tax spending. Per-person items drop to the survivor fraction after the first death. The mortgage, property tax, homeowners insurance and maintenance belong on the Home screen, not here. Mark charitable gifts and medical costs (such as long-term care) as tax-deductible: they count if itemizing beats the standard deduction."
    >
      <FieldRow>
        <Field
          leverPath="expenses.survivorFraction"
          label="Survivor spending fraction"
          tip={TIPS['expenses.survivorFraction']}
          type="percent"
          min={0}
          max={1}
          value={s.expenses.survivorFraction}
          onCommit={(v) =>
            updateScenario((d) => {
              d.expenses.survivorFraction = v as number
            })
          }
        />
        <Field
          leverPath="expenses.bequestTarget"
          label="Bequest target (real, after tax)"
          tip={TIPS['expenses.bequestTarget']}
          type="currency"
          min={0}
          value={s.expenses.bequestTarget}
          onCommit={(v) =>
            updateScenario((d) => {
              d.expenses.bequestTarget = v as number
            })
          }
        />
      </FieldRow>
      {fromPlens && (
        <FieldRow>
          <SwitchField
            label="Take expenses from the budget"
            tip="Next year's budget becomes year 1 of the plan, and the year after's draft year 2; later years grow by each group's indexing. Your entered expenses stay for switching back."
            checked={s.expensesFrom === 'budget'}
            onChange={(on) =>
              updateScenario(
                (d) => {
                  d.expensesFrom = on ? 'budget' : undefined
                },
                on ? 'Take expenses from the budget' : 'Use entered expenses',
              )
            }
          />
        </FieldRow>
      )}
      {s.expensesFrom === 'budget' && <BudgetExpenses year={Number(file.household.baseDate.slice(0, 4))} />}
      <h3 className="font-medium text-xs">
        Nondiscretionary expenses{s.expensesFrom === 'budget' ? ' (entered, not used while the budget is)' : ''}
      </h3>
      <p className="text-muted-foreground text-xs">
        Needs you would pay in any case (living costs, insurance, debts). Scaled by the nondiscretionary spending lever.
      </p>
      <DataGrid
        label="Nondiscretionary expenses"
        rows={s.expenses.items}
        columns={columns}
        dimRow={isExcluded}
        newRow={newRow}
        onChange={(rows) =>
          updateScenario((d) => {
            d.expenses.items = rows
          })
        }
      />
      <h3 className="font-medium text-xs">
        Discretionary expenses{s.expensesFrom === 'budget' ? ' (entered, not used while the budget is)' : ''}
      </h3>
      <p className="text-muted-foreground text-xs">
        Wants you could trim (travel, gifts, hobbies). Scaled by the discretionary spending lever.
      </p>
      <DataGrid
        label="Discretionary expenses"
        rows={s.expenses.discretionary}
        columns={columns}
        dimRow={isExcluded}
        newRow={newRow}
        onChange={(rows) =>
          updateScenario((d) => {
            d.expenses.discretionary = rows
          })
        }
      />
    </Panel>
  )
}

/** The budget's expenses as the plan uses them: read-only here, edited in Next Year's budget editor [FR-BUD-23]. */
function BudgetExpenses({ year }: { year: number }) {
  const s = useActiveScenario()
  const plan = useBudgetPlanFor(s)
  if (!plan) {
    return (
      <p className="text-destructive text-xs" role="status">
        There's no budget for {year}, the plan's first year, so the entered expenses are used. Start one in Next Year.
      </p>
    )
  }
  return (
    <section aria-label="Expenses from the budget" className="grid gap-2">
      <p className="text-muted-foreground text-xs">
        From the {year} budget{' '}
        {plan.items.concat(plan.discretionary).some((i) => i.start.startsWith(String(year + 1)))
          ? `and the ${year + 1} draft`
          : ''}
        , by planning group. Edit them in Next Year's budget editor.{' '}
        {plan.excluded.length > 0 &&
          `${plan.excluded.length} line${plan.excluded.length > 1 ? 's' : ''} the plan models itself (taxes, healthcare, the home) ${plan.excluded.length > 1 ? 'are' : 'is'} left out.`}
      </p>
      <DataGrid
        label="Nondiscretionary expenses from the budget"
        rows={plan.items}
        columns={columns}
        readOnly
        onChange={() => {}}
      />
      <DataGrid
        label="Discretionary expenses from the budget"
        rows={plan.discretionary}
        columns={columns}
        readOnly
        onChange={() => {}}
      />
    </section>
  )
}
