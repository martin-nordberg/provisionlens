import { useState } from 'react'
import { Field, FieldRow, Panel } from '@/app/components/fields.tsx'
import { DataGrid, type GridColumn } from '@/app/components/grid/DataGrid.tsx'
import { ACTIVE_TOGGLE, TOGGLE_GROUP } from '@/app/components/toggleStyle.ts'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { cn } from '@/lib/utils'
import type { BusinessT, PlanContributionT, PlanScenarioT, WorkT } from '@/schema/model.ts'
import { updateScenario, useActiveScenario, useFile } from '@/state/scenario.ts'

// Setup › Work [FR-BLD-1, FR-BLD-2, FR-BLD-8, FR-BLD-10]: each adult's pay with growth, dated changes and bonuses, the
// planned retirement month, saving from pay (with the employer's match), and any business. Pay replaces the projected
// earnings rows and extends the Social Security record.

type Key = 'person1' | 'person2'
type Change = WorkT['changes'][number]
type BonusT = WorkT['bonuses'][number]

const typeLabels: Record<string, string> = {
  traditional_401k: 'Traditional 401(k)',
  roth_401k: 'Roth 401(k)',
  traditional_ira: 'Traditional IRA',
  roth_ira: 'Roth IRA',
  hsa: 'HSA',
  taxable: 'Taxable',
  cash: 'Cash',
  inherited_ira: 'Inherited IRA',
}

/** Accounts as options: the value is the account's id, given one when picked (`#n` until then). */
function accountOptions(s: PlanScenarioT, filter: (a: PlanScenarioT['accounts'][number]) => boolean = () => true) {
  return s.accounts.flatMap((a, i) =>
    filter(a) ? [{ value: a.id ?? `#${i}`, label: a.label ?? `${typeLabels[a.type] ?? a.type} ${i + 1}` }] : [],
  )
}

/** The id to store for a picked account, giving it one if it has none. */
function idFor(d: PlanScenarioT, v: string): string {
  if (!v.startsWith('#')) return v
  const i = Number(v.slice(1))
  const acc = d.accounts[i]!
  acc.id ??= `account-${i + 1}`
  return acc.id
}

export function WorkPanel() {
  const s = useActiveScenario()
  const file = useFile()
  const [who, setWho] = useState<Key>('person1')
  if (!s || !file) return null
  const two = file.household.people.person2 !== undefined
  const key: Key = two ? who : 'person1'
  const w = s.work[key]
  const set = (recipe: (w: WorkT, d: PlanScenarioT) => void) =>
    updateScenario((d) => {
      recipe(d.work[key], d)
    })
  const names = { person1: file.household.people.person1.name, person2: file.household.people.person2?.name ?? '' }

  const changeColumns: GridColumn<Change>[] = [
    {
      id: 'date',
      header: 'From',
      tip: 'The month the change takes effect.',
      type: 'yearMonth',
      width: 90,
      get: (r) => r.date,
      set: (r, v) => ({ ...r, date: v as string }),
    },
    {
      id: 'salary',
      header: 'New pay (today’s $)',
      tip: 'A new yearly salary from this month, such as a new job; 0 for a gap like parental leave or a job loss.',
      type: 'currency',
      width: 130,
      optional: true,
      min: 0,
      get: (r) => r.salary,
      set: (r, v) => (v === undefined ? { ...r, salary: undefined } : { ...r, salary: v as number, raise: undefined }),
    },
    {
      id: 'raise',
      header: 'Raise',
      tip: 'Or a raise from this month, as a percentage of current pay.',
      type: 'percent',
      width: 80,
      optional: true,
      get: (r) => r.raise,
      set: (r, v) => (v === undefined ? { ...r, raise: undefined } : { ...r, raise: v as number, salary: undefined }),
    },
    {
      id: 'note',
      header: 'Note',
      tip: 'What the change is, for yourself.',
      type: 'text',
      width: 160,
      get: (r) => r.note ?? '',
      set: (r, v) => ({ ...r, note: (v as string) || undefined }),
    },
  ]
  const bonusColumns: GridColumn<BonusT>[] = [
    {
      id: 'amount',
      header: 'Amount (today’s $)',
      tip: 'The bonus before tax, in today’s dollars.',
      type: 'currency',
      width: 120,
      min: 0,
      get: (r) => r.amount,
      set: (r, v) => ({ ...r, amount: v as number }),
    },
    {
      id: 'date',
      header: 'Month',
      tip: 'The month it’s paid (the first one, if yearly).',
      type: 'yearMonth',
      width: 90,
      get: (r) => r.date,
      set: (r, v) => ({ ...r, date: v as string }),
    },
    {
      id: 'yearly',
      header: 'Yearly',
      tip: 'Paid every year in that month.',
      type: 'boolean',
      width: 70,
      get: (r) => r.yearly,
      set: (r, v) => ({ ...r, yearly: v as boolean }),
    },
    {
      id: 'until',
      header: 'Until',
      tip: 'For a yearly bonus, the last month it can be paid.',
      type: 'yearMonth',
      width: 90,
      optional: true,
      get: (r) => r.until,
      set: (r, v) => ({ ...r, until: v as string | undefined }),
    },
  ]
  const savingColumns: GridColumn<PlanContributionT>[] = [
    {
      id: 'account',
      header: 'Account',
      tip: 'Where the saving goes: a 401(k) or similar plan, an IRA, an HSA or a taxable account.',
      type: 'select',
      width: 170,
      options: accountOptions(s),
      get: (r) => r.account,
      set: (r, v) => ({ ...r, account: v as string }),
    },
    {
      id: 'percent',
      header: '% of pay',
      tip: 'The share of pay saved, such as 6%. Leave blank to enter a yearly amount instead.',
      type: 'percent',
      width: 80,
      optional: true,
      min: 0,
      max: 1,
      get: (r) => r.percent,
      set: (r, v) => ({ ...r, percent: v as number | undefined }),
    },
    {
      id: 'amount',
      header: 'Or yearly (today’s $)',
      tip: 'A yearly amount saved instead of a share of pay, in today’s dollars.',
      type: 'currency',
      width: 120,
      optional: true,
      min: 0,
      get: (r) => r.amount,
      set: (r, v) => ({ ...r, amount: v as number | undefined }),
    },
    {
      id: 'roth',
      header: 'Roth share',
      tip: 'For a plan with both, the share deferred as Roth (after tax); the rest is traditional (pre-tax).',
      type: 'percent',
      width: 80,
      min: 0,
      max: 1,
      get: (r) => r.rothShare,
      set: (r, v) => ({ ...r, rothShare: v as number }),
    },
    ...([0, 1] as const).flatMap((t): GridColumn<PlanContributionT>[] => [
      {
        id: `m${t}rate`,
        header: `Match ${t + 1}`,
        tip: `The employer's match rate for tier ${t + 1}, such as 100% or 50%.`,
        type: 'percent',
        width: 72,
        optional: true,
        min: 0,
        max: 2,
        get: (r) => r.match[t]?.rate,
        set: (r, v) => setTier(r, t, 'rate', v as number | undefined),
      },
      {
        id: `m${t}upTo`,
        header: `on up to`,
        tip: `Tier ${t + 1} matches deferrals up to this share of pay, such as the first 3%.`,
        type: 'percent',
        width: 72,
        optional: true,
        min: 0,
        max: 1,
        get: (r) => r.match[t]?.upTo,
        set: (r, v) => setTier(r, t, 'upTo', v as number | undefined),
      },
    ]),
    {
      id: 'nonElective',
      header: 'Employer extra',
      tip: 'An employer contribution as a share of pay that doesn’t depend on yours (non-elective).',
      type: 'percent',
      width: 90,
      min: 0,
      max: 1,
      get: (r) => r.nonElective,
      set: (r, v) => ({ ...r, nonElective: v as number }),
    },
  ]
  const businessColumns: GridColumn<BusinessT>[] = [
    {
      id: 'label',
      header: 'Business',
      tip: 'A sole proprietorship or single-member LLC this adult owns.',
      type: 'text',
      width: 130,
      get: (r) => r.label,
      set: (r, v) => ({ ...r, label: v as string }),
    },
    {
      id: 'profit',
      header: 'Net profit (today’s $)',
      tip: 'Expected yearly net profit (Schedule C), in today’s dollars.',
      type: 'currency',
      width: 130,
      min: 0,
      get: (r) => r.netProfit,
      set: (r, v) => ({ ...r, netProfit: v as number }),
    },
    {
      id: 'growth',
      header: 'Real growth',
      tip: 'How fast profit grows above inflation; blank uses the wage growth assumption.',
      type: 'percent',
      width: 80,
      optional: true,
      get: (r) => r.realGrowth,
      set: (r, v) => ({ ...r, realGrowth: v as number | undefined }),
    },
    {
      id: 'plan',
      header: 'Plan',
      tip: 'A SEP IRA or a solo 401(k) for the business, if any.',
      type: 'select',
      width: 100,
      options: [
        { value: 'none', label: 'None' },
        { value: 'sep', label: 'SEP IRA' },
        { value: 'solo401k', label: 'Solo 401(k)' },
      ],
      get: (r) => r.plan?.kind ?? 'none',
      set: (r, v) =>
        v === 'none'
          ? { ...r, plan: undefined }
          : {
              ...r,
              plan: { account: '', rothShare: 0, employerRate: 0.2, ...r.plan, kind: v as 'sep' | 'solo401k' },
            },
    },
    {
      id: 'planAccount',
      header: 'Plan account',
      tip: 'The account the plan’s contributions go to: a traditional IRA for a SEP, a traditional 401(k) for a solo plan.',
      type: 'select',
      width: 150,
      optional: true,
      options: accountOptions(s, (a) => a.type === 'traditional_ira' || a.type === 'traditional_401k'),
      get: (r) => r.plan?.account || undefined,
      set: (r, v) => (r.plan ? { ...r, plan: { ...r.plan, account: (v as string) ?? '' } } : r),
    },
    {
      id: 'deferral',
      header: 'Solo deferral',
      tip: 'For a solo 401(k), the employee deferral as a share of net earnings.',
      type: 'percent',
      width: 90,
      optional: true,
      min: 0,
      max: 1,
      get: (r) => r.plan?.deferralPercent,
      set: (r, v) => (r.plan ? { ...r, plan: { ...r.plan, deferralPercent: v as number | undefined } } : r),
    },
    {
      id: 'employerRate',
      header: 'Employer rate',
      tip: 'The business’s contribution as a share of net earnings, up to 20%.',
      type: 'percent',
      width: 90,
      min: 0,
      max: 0.2,
      get: (r) => r.plan?.employerRate ?? 0,
      set: (r, v) => (r.plan ? { ...r, plan: { ...r.plan, employerRate: v as number } } : r),
    },
    {
      id: 'health',
      header: 'Health insurance',
      tip: 'Self-employed health insurance premiums a year, for the deduction (the cost itself is in Setup › Health care).',
      type: 'currency',
      width: 110,
      min: 0,
      get: (r) => r.healthInsurance,
      set: (r, v) => ({ ...r, healthInsurance: v as number }),
    },
  ]
  return (
    <Panel
      title="Work"
      description="Pay and saving from it through each adult’s retirement month. Pay entered here replaces the projected earnings rows and extends the Social Security record; it also turns on the working years in the Console."
    >
      {two && (
        <ToggleGroup
          type="single"
          size="sm"
          value={key}
          onValueChange={(v) => v && setWho(v as Key)}
          aria-label="Adult"
          className={cn(TOGGLE_GROUP, 'justify-self-start')}
        >
          <ToggleGroupItem value="person1" className={ACTIVE_TOGGLE}>
            {names.person1}
          </ToggleGroupItem>
          <ToggleGroupItem value="person2" className={ACTIVE_TOGGLE}>
            {names.person2}
          </ToggleGroupItem>
        </ToggleGroup>
      )}
      <FieldRow>
        <Field
          label="Pay (today’s $)"
          tip="Yearly gross pay now, before taxes and saving."
          type="currency"
          min={0}
          value={w.salary}
          onCommit={(v) =>
            set((x) => {
              x.salary = v as number
            })
          }
        />
        <Field
          label="Real growth"
          tip="How fast this adult's pay grows above inflation; blank uses the wage growth assumption."
          type="percent"
          optional
          value={w.realGrowth}
          onCommit={(v) =>
            set((x) => {
              x.realGrowth = v as number | undefined
            })
          }
        />
        <Field
          label="Retirement month"
          tip="The first month without pay: saving from pay stops and retirement begins."
          type="yearMonth"
          optional
          value={w.retireAt}
          onCommit={(v) =>
            set((x) => {
              x.retireAt = v as string | undefined
            })
          }
        />
      </FieldRow>
      <h3 className="font-medium text-xs">Changes to pay</h3>
      <DataGrid
        label="Changes to pay"
        rows={w.changes}
        columns={changeColumns}
        newRow={() => ({ date: file.household.baseDate, raise: 0.03 })}
        onChange={(rows) =>
          set((x) => {
            x.changes = rows
          })
        }
      />
      <h3 className="font-medium text-xs">Bonuses</h3>
      <DataGrid
        label="Bonuses"
        rows={w.bonuses}
        columns={bonusColumns}
        newRow={() => ({ amount: 0, date: file.household.baseDate, yearly: true })}
        onChange={(rows) =>
          set((x) => {
            x.bonuses = rows
          })
        }
      />
      <h3 className="font-medium text-xs">Saving from pay</h3>
      <DataGrid
        label="Saving from pay"
        rows={w.contributions}
        columns={savingColumns}
        newRow={() => ({
          account: accountOptions(s)[0]?.value ?? '',
          percent: 0.06,
          rothShare: 0,
          match: [],
          nonElective: 0,
        })}
        onChange={(rows) =>
          set((x, d) => {
            x.contributions = rows.map((r) => ({ ...r, account: idFor(d, r.account) }))
          })
        }
      />
      <h3 className="font-medium text-xs">Business</h3>
      <DataGrid
        label="Businesses"
        rows={w.businesses}
        columns={businessColumns}
        newRow={() => ({ label: 'Business', netProfit: 0, changes: [], healthInsurance: 0 })}
        onChange={(rows) =>
          set((x, d) => {
            x.businesses = rows.map((r) =>
              r.plan?.account ? { ...r, plan: { ...r.plan, account: idFor(d, r.plan.account) } } : r,
            )
          })
        }
      />
    </Panel>
  )
}

function setTier(r: PlanContributionT, t: 0 | 1, field: 'rate' | 'upTo', v: number | undefined): PlanContributionT {
  const match = [...r.match]
  if (v === undefined) {
    if (match[t]) match.splice(t)
    return { ...r, match }
  }
  match[t] = { rate: match[t]?.rate ?? 1, upTo: match[t]?.upTo ?? 0.03, [field]: v }
  return { ...r, match: match.filter(Boolean) }
}
