import { Field, FieldRow, Panel, SelectField } from '@/app/components/fields.tsx'
import { DataGrid, type GridColumn } from '@/app/components/grid/DataGrid.tsx'
import type { DebtT, PlanScenarioT } from '@/schema/model.ts'
import { updateScenario, useActiveScenario, useFile } from '@/state/scenario.ts'

// Setup › Debts [FR-GOAL-5, FR-GOAL-7, D: OQ-BLD-7]: student loans, auto loans, cards and other debts other than the
// mortgage (the Home screen has it), and how extra money pays them down.

const kinds: { value: DebtT['kind']; label: string }[] = [
  { value: 'federal-student', label: 'Federal student loan' },
  { value: 'private-student', label: 'Private student loan' },
  { value: 'auto', label: 'Auto loan' },
  { value: 'credit-card', label: 'Credit card' },
  { value: 'heloc', label: 'Home equity' },
  { value: 'personal', label: 'Personal loan' },
  { value: 'other', label: 'Other' },
]

const columns: GridColumn<DebtT>[] = [
  {
    id: 'label',
    header: 'Debt',
    tip: 'A name for the loan or card.',
    type: 'text',
    width: 140,
    get: (r) => r.label,
    set: (r, v) => ({ ...r, label: v as string }),
  },
  {
    id: 'kind',
    header: 'Kind',
    tip: 'Student loan interest is deductible; the rest isn’t.',
    type: 'select',
    width: 140,
    options: kinds,
    get: (r) => r.kind,
    set: (r, v) => ({ ...r, kind: v as DebtT['kind'] }),
  },
  {
    id: 'balance',
    header: 'Balance',
    tip: 'What’s owed on the statement.',
    type: 'currency',
    width: 100,
    min: 0,
    get: (r) => r.balance,
    set: (r, v) => ({ ...r, balance: v as number }),
  },
  {
    id: 'asOf',
    header: 'As of',
    tip: 'The statement month of that balance.',
    type: 'yearMonth',
    width: 90,
    get: (r) => r.asOf,
    set: (r, v) => ({ ...r, asOf: v as string }),
  },
  {
    id: 'rate',
    header: 'Rate',
    tip: 'The annual interest rate.',
    type: 'percent',
    width: 70,
    min: 0,
    max: 0.5,
    get: (r) => r.rate,
    set: (r, v) => ({ ...r, rate: v as number }),
  },
  {
    id: 'payment',
    header: 'Monthly payment',
    tip: 'The required monthly payment.',
    type: 'currency',
    width: 110,
    min: 0,
    get: (r) => r.payment,
    set: (r, v) => ({ ...r, payment: v as number }),
  },
  {
    id: 'forgive',
    header: 'Forgiven',
    tip: 'For a loan with forgiveness (such as Public Service Loan Forgiveness), the month the rest is forgiven.',
    type: 'yearMonth',
    width: 90,
    optional: true,
    get: (r) => r.forgiveness?.date,
    set: (r, v) => ({ ...r, forgiveness: v === undefined ? undefined : { ...r.forgiveness, date: v as string } }),
  },
]

export function DebtsPanel() {
  const s = useActiveScenario()
  const file = useFile()
  if (!s || !file) return null
  const st = s.debtStrategy
  const set = (recipe: (d: PlanScenarioT) => void) => updateScenario(recipe)
  return (
    <Panel
      title="Debts"
      description="Loans and cards other than the mortgage (on the Home screen). Their payments are spending; extra money pays them down by the strategy, and the Saving list can add more for high-rate debt."
    >
      <DataGrid
        label="Debts"
        rows={s.debts}
        columns={columns}
        newRow={(): DebtT => ({
          label: 'New loan',
          kind: 'other',
          balance: 0,
          asOf: file.household.baseDate,
          rate: 0.06,
          payment: 0,
          refinances: [],
        })}
        onChange={(rows) =>
          set((d) => {
            d.debts = rows
          })
        }
      />
      <FieldRow>
        <SelectField
          label="Strategy"
          tip="Minimum payments only, or extra toward the highest rate first (avalanche), the smallest balance first (snowball), or one loan."
          value={st.kind}
          options={[
            { value: 'minimum', label: 'Minimum payments' },
            { value: 'avalanche', label: 'Highest rate first' },
            { value: 'snowball', label: 'Smallest balance first' },
            { value: 'targeted', label: 'One loan first' },
          ]}
          onChange={(v) =>
            set((d) => {
              d.debtStrategy.kind = v
            })
          }
        />
        <Field
          label="Extra a month"
          tip="Paid on top of the required payments each month; paid-off loans' payments join it."
          type="currency"
          min={0}
          value={st.extraMonthly}
          onCommit={(v) =>
            set((d) => {
              d.debtStrategy.extraMonthly = v as number
            })
          }
        />
        {st.kind === 'targeted' && s.debts.length > 0 && (
          <SelectField
            label="Loan first"
            tip="The loan extra money goes to first."
            value={st.target ?? s.debts[0]!.label}
            options={s.debts.map((d) => ({ value: d.id ?? d.label, label: d.label }))}
            onChange={(v) =>
              set((d) => {
                d.debtStrategy.target = v
              })
            }
          />
        )}
      </FieldRow>
    </Panel>
  )
}
