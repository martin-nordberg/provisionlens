import { Field, FieldRow, Panel, ScopeNote, SelectField } from '@/app/components/fields.tsx'
import { DataGrid, type GridColumn } from '@/app/components/grid/DataGrid.tsx'
import { formatCurrency } from '@/app/components/grid/parse.ts'
import { TIPS } from '@/app/tips.ts'
import { formatAge, formatYM } from '@/engine/core/dates.ts'
import { updateFile, updateScenario, useActiveScenario, useFile, usePrepared } from '@/state/scenario.ts'
import { personName, presentPeople, type Who } from '../people.ts'

type Step = { effective: string; payablePercent: number }
const stepColumns: GridColumn<Step>[] = [
  {
    id: 'effective',
    header: 'From (month)',
    tip: TIPS['trustFund.steps.effective'],
    type: 'yearMonth',
    width: 110,
    get: (r) => r.effective,
    set: (r, v) => ({ ...r, effective: v as string }),
  },
  {
    id: 'pct',
    header: 'Payable %',
    tip: TIPS['trustFund.steps.payablePercent'],
    type: 'number',
    width: 90,
    min: 0,
    max: 100,
    get: (r) => r.payablePercent,
    set: (r, v) => ({ ...r, payablePercent: v as number }),
  },
]

const presets = [
  { value: 'none' as const, label: 'No cut' },
  { value: 'trustees_2026_oasi' as const, label: 'Trustees 2026 OASI (78% from 2033)' },
  { value: 'trustees_2026_oasdi' as const, label: 'Trustees 2026 OASDI (83% from mid-2034)' },
  { value: 'custom' as const, label: 'Custom' },
]

const statuses = [
  { value: 'not_claiming' as const, label: 'Not yet claiming' },
  { value: 'claiming' as const, label: 'Already claiming' },
]

/** Each adult's Social Security [FR-HH-3]: an earnings record (Earnings panel), or a benefit already started. */
export function SocialSecurityPanel() {
  const file = useFile()
  const s = useActiveScenario()
  const prep = usePrepared()
  if (!file || !s) return null
  const person = (who: Who, index: 0 | 1) => {
    const ss = file.household.people[who]!.ss
    const name = personName(file, who)
    const engine = prep?.people[index]
    return (
      <div key={who} className="grid gap-1">
        <h3 className="font-medium text-xs">{name}</h3>
        <FieldRow>
          <SelectField
            label="Social Security"
            tip={TIPS['ss.status']}
            value={ss.status}
            options={statuses}
            onChange={(v) =>
              updateFile((f) => {
                const p = f.household.people[who]!
                if (v === p.ss.status) return
                p.ss =
                  v === 'claiming'
                    ? { status: 'claiming', currentMonthly: 0, claimedDate: f.household.baseDate }
                    : { status: 'not_claiming' }
              })
            }
          />
          {ss.status === 'claiming' ? (
            <>
              <Field
                label="Current monthly benefit"
                tip={TIPS['ss.currentMonthly']}
                type="currency"
                min={0}
                value={ss.currentMonthly}
                onCommit={(v) =>
                  updateFile((f) => {
                    const x = f.household.people[who]!.ss
                    if (x.status === 'claiming') x.currentMonthly = v as number
                  })
                }
              />
              <Field
                label="Month the benefit started"
                tip={TIPS['ss.claimedDate']}
                type="yearMonth"
                value={ss.claimedDate}
                onCommit={(v) =>
                  updateFile((f) => {
                    const x = f.household.people[who]!.ss
                    if (x.status === 'claiming') x.claimedDate = v as string
                  })
                }
              />
            </>
          ) : (
            <Field
              label="Planned claiming month"
              tip={TIPS['ss.plannedClaim']}
              type="yearMonth"
              optional
              value={ss.plannedClaim}
              hint={
                prep?.claimants.includes(index)
                  ? 'Searched: the recommendation chooses it'
                  : 'Full retirement age if blank'
              }
              onCommit={(v) =>
                updateFile((f) => {
                  const x = f.household.people[who]!.ss
                  if (x.status === 'not_claiming') x.plannedClaim = v as string | undefined
                })
              }
            />
          )}
        </FieldRow>
        {engine && (
          <div className="rounded-md border bg-muted/40 p-2 text-xs" data-testid={`ss-summary-${who}`}>
            FRA {formatAge(engine.age.fraMonths)} in {formatYM(engine.age.fraMonth)}.{' '}
            {engine.ss.kind === 'claiming'
              ? `Derived PIA ${formatCurrency(engine.ss.pia)}.`
              : prep.claimants.includes(index)
                ? prep.claimants.length === 2
                  ? 'The recommendation searches both adults’ claiming months together, in quarterly pairs.'
                  : `Claiming months searched: ${formatYM(prep.candidates[0]!)} to ${formatYM(prep.candidates.at(-1)!)}.`
                : engine.age.ageAt(prep.baseYM) < 52 * 12
                  ? `More than 10 years from 62, so the claim is an assumption, not a recommendation: ${formatYM(engine.ss.plannedClaim)} (indicative).`
                  : `Assumed to claim in ${formatYM(engine.ss.plannedClaim)}.`}
          </div>
        )}
      </div>
    )
  }
  return (
    <Panel
      title="Social Security"
      description="For each adult: not yet claiming (benefits come from the earnings record), or already claiming (the PIA is derived from the current benefit)."
    >
      {presentPeople(file).map((who, i) => person(who, i as 0 | 1))}
      <h3 className="font-medium text-xs">
        Trust fund
        <ScopeNote scope="this" />
      </h3>
      <FieldRow>
        <SelectField
          label="Benefit cut"
          tip={TIPS['trustFund.preset']}
          value={s.trustFund.preset}
          options={presets}
          onChange={(v) =>
            updateScenario((d) => {
              d.trustFund.preset = v
            })
          }
          className="col-span-2"
        />
      </FieldRow>
      {s.trustFund.preset === 'custom' && (
        <DataGrid
          label="Trust fund steps"
          rows={s.trustFund.steps}
          columns={stepColumns}
          newRow={() => ({ effective: '2033-01', payablePercent: 80 })}
          onChange={(rows) =>
            updateScenario((d) => {
              d.trustFund.steps = rows
            })
          }
        />
      )}
    </Panel>
  )
}
