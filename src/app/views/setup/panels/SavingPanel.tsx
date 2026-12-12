import { ArrowDown, ArrowUp } from 'lucide-react'
import { Field, FieldRow, Panel, SelectField } from '@/app/components/fields.tsx'
import { Button } from '@/components/ui/button'
import { completeOrder } from '@/engine/withdraw/solver.ts'
import type { ScenarioT } from '@/schema/model.ts'
import { updateScenario, useActiveScenario } from '@/state/scenario.ts'

// Setup › Saving [FR-BLD-4, D: OQ-BLD-2, D: OQ-BLD-27]: where a working year's surplus goes, in priority order, and
// where a shortfall is drawn from. The emergency fund is months of spending held in a cash account.

const STEP_LABELS: Record<ScenarioT['saving']['order'][number], string> = {
  match: 'The employer match',
  pledges: 'Giving pledges due this year',
  'emergency-month': 'One month of emergency fund',
  'high-rate-debt': 'Debt above the rate threshold',
  'emergency-full': 'The full emergency fund',
  hsa: 'The HSA',
  retirement: 'Retirement savings up to the target',
  'must-have-goals': 'Must-have goals, by date',
  'nice-to-have-goals': 'Nice-to-have goals, by date',
  'extra-mortgage': 'Extra mortgage principal',
  taxable: 'Taxable investing',
}
const KIND_LABELS: Record<ScenarioT['saving']['shortfallOrder'][number], string> = {
  cash: 'Cash (and the emergency fund)',
  taxable: 'Taxable',
  roth: 'Roth',
  traditional: 'Traditional',
  inherited_traditional: 'Inherited traditional',
  inherited_roth: 'Inherited Roth',
  hsa: 'HSA',
  deferred_annuity: 'Deferred annuity',
}

function Ordered<T extends string>({
  label,
  items,
  labels,
  onChange,
}: {
  label: string
  items: T[]
  labels: Record<T, string>
  onChange: (items: T[]) => void
}) {
  const move = (i: number, d: number) => {
    const next = [...items]
    ;[next[i], next[i + d]] = [next[i + d]!, next[i]!]
    onChange(next)
  }
  return (
    <ol aria-label={label} className="grid max-w-md gap-0.5 text-xs">
      {items.map((it, i) => (
        <li key={it} className="flex items-center gap-1 rounded border px-2 py-0.5">
          <span className="w-5 text-muted-foreground tabular-nums">{i + 1}.</span>
          <span className="flex-1">{labels[it]}</span>
          <Button
            size="icon-xs"
            variant="ghost"
            aria-label={`Move ${labels[it]} up`}
            disabled={i === 0}
            onClick={() => move(i, -1)}
          >
            <ArrowUp />
          </Button>
          <Button
            size="icon-xs"
            variant="ghost"
            aria-label={`Move ${labels[it]} down`}
            disabled={i === items.length - 1}
            onClick={() => move(i, 1)}
          >
            <ArrowDown />
          </Button>
        </li>
      ))}
    </ol>
  )
}

export function SavingPanel() {
  const s = useActiveScenario()
  if (!s) return null
  const sv = s.saving
  const set = (recipe: (v: ScenarioT['saving']) => void) =>
    updateScenario((d) => {
      recipe(d.saving)
    })
  const cash = s.accounts.flatMap((a, i) =>
    a.type === 'cash' ? [{ value: a.id ?? `#${i}`, label: a.label ?? `Cash ${i + 1}` }] : [],
  )
  return (
    <Panel
      title="Saving"
      description="In a working year, a surplus goes down this list: each step takes what it can, up to its limit, and passes the rest on. A shortfall draws savings in the second order and is flagged."
    >
      <FieldRow>
        <Field
          label="Retirement savings target"
          tip="The share of pay to save for retirement each working year, through payroll and IRAs, as the surplus allows."
          type="percent"
          min={0}
          max={1}
          value={sv.retirementTarget}
          onCommit={(v) =>
            set((x) => {
              x.retirementTarget = v as number
            })
          }
        />
        <Field
          label="Emergency fund (months)"
          tip="Months of spending to keep in cash for emergencies."
          type="number"
          min={0}
          max={24}
          value={sv.emergencyMonths}
          onCommit={(v) =>
            set((x) => {
              x.emergencyMonths = v as number
            })
          }
        />
        {cash.length > 0 && (
          <SelectField
            label="Emergency fund account"
            tip="The cash account that holds the emergency fund."
            value={sv.emergencyAccount ?? cash[0]!.value}
            options={cash}
            onChange={(v) =>
              updateScenario((d) => {
                let id = v
                if (v.startsWith('#')) {
                  const acc = d.accounts[Number(v.slice(1))]!
                  acc.id ??= `account-${Number(v.slice(1)) + 1}`
                  id = acc.id
                }
                d.saving.emergencyAccount = id
              })
            }
          />
        )}
        <Field
          label="Pay down debt above"
          tip="Debt with a rate above this is paid down early from the surplus, highest rate first."
          type="percent"
          min={0}
          max={0.5}
          value={sv.debtRate}
          onCommit={(v) =>
            set((x) => {
              x.debtRate = v as number
            })
          }
        />
      </FieldRow>
      <h3 className="font-medium text-xs">Where a surplus goes</h3>
      <Ordered
        label="Where a surplus goes"
        items={[...sv.order]}
        labels={STEP_LABELS}
        onChange={(order) =>
          set((x) => {
            x.order = order
          })
        }
      />
      <h3 className="font-medium text-xs">Where a shortfall comes from</h3>
      <Ordered
        label="Where a shortfall comes from"
        items={completeOrder(sv.shortfallOrder) as ScenarioT['saving']['shortfallOrder']}
        labels={KIND_LABELS}
        onChange={(order) =>
          set((x) => {
            x.shortfallOrder = order
          })
        }
      />
    </Panel>
  )
}
