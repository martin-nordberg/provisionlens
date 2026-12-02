import { Field, FieldRow, Panel, SelectField } from '@/app/components/fields.tsx'
import { TIPS } from '@/app/tips.ts'
import { updateScenario, useActiveScenario, useFile } from '@/state/scenario.ts'
import { personName, presentPeople } from '../people.ts'

const coverages = [
  { value: 'cobra' as const, label: 'COBRA' },
  { value: 'employer' as const, label: 'Employer plan' },
  { value: 'aca' as const, label: 'Marketplace (ACA)' },
]

export function HealthCarePanel() {
  const s = useActiveScenario()
  const file = useFile()
  if (!s || !file) return null
  const h = s.healthcare
  return (
    <Panel
      title="Health care"
      description="Before 65: COBRA at a fixed premium, assumed to last until 65. From 65: Medicare Part B and D premiums (with IRMAA) come from the rule tables. Amounts are in base-date dollars and grow with medical inflation."
    >
      <FieldRow>
        <Field
          leverPath="healthcare.medicalInflationSpread"
          label="Medical inflation above CPI"
          tip={TIPS['healthcare.medicalInflationSpread']}
          type="percent"
          min={-0.05}
          max={0.1}
          value={h.medicalInflationSpread}
          onCommit={(v) =>
            updateScenario((d) => {
              d.healthcare.medicalInflationSpread = v as number
            })
          }
        />
      </FieldRow>
      {presentPeople(file).map((who) => (
        <div key={who} className="grid gap-2">
          <h3 className="font-medium text-xs">Before Medicare — {personName(file, who)}</h3>
          <FieldRow>
            <SelectField
              label="Coverage"
              tip={TIPS['healthcare.pre65.coverage']}
              value={h.pre65[who].coverage}
              options={coverages}
              onChange={(v) =>
                updateScenario((d) => {
                  d.healthcare.pre65[who].coverage = v
                })
              }
            />
            {h.pre65[who].coverage === 'aca' && (
              <Field
                label="Benchmark silver premium (monthly)"
                tip={TIPS['healthcare.pre65.acaBenchmarkMonthly']}
                type="currency"
                min={0}
                optional
                value={h.pre65[who].acaBenchmarkMonthly}
                hint="Blank = the premium you pay"
                onCommit={(v) =>
                  updateScenario((d) => {
                    d.healthcare.pre65[who].acaBenchmarkMonthly = v as number | undefined
                  })
                }
              />
            )}
            <Field
              label="Premium (monthly)"
              tip={TIPS['healthcare.pre65.cobraMonthly']}
              type="currency"
              min={0}
              value={h.pre65[who].cobraMonthly}
              onCommit={(v) =>
                updateScenario((d) => {
                  d.healthcare.pre65[who].cobraMonthly = v as number
                })
              }
            />
            <Field
              label="COBRA starts (month)"
              tip={TIPS['healthcare.pre65.start']}
              type="yearMonth"
              optional
              value={h.pre65[who].start}
              hint="Blank = from the base date"
              onCommit={(v) =>
                updateScenario((d) => {
                  d.healthcare.pre65[who].start = v as string | undefined
                })
              }
            />
            <Field
              label="Out-of-pocket (annual)"
              tip={TIPS['healthcare.pre65.outOfPocket']}
              type="currency"
              min={0}
              value={h.pre65[who].outOfPocket}
              onCommit={(v) =>
                updateScenario((d) => {
                  d.healthcare.pre65[who].outOfPocket = v as number
                })
              }
            />
          </FieldRow>
        </div>
      ))}
      <h3 className="font-medium text-xs">Medicare (per person)</h3>
      <FieldRow>
        <Field
          leverPath="healthcare.medicare.medigapAnnual"
          label="Medigap / Advantage premium (annual)"
          tip={TIPS['healthcare.medicare.medigapAnnual']}
          type="currency"
          min={0}
          value={h.medicare.medigapAnnual}
          onCommit={(v) =>
            updateScenario((d) => {
              d.healthcare.medicare.medigapAnnual = v as number
            })
          }
        />
        <Field
          leverPath="healthcare.medicare.outOfPocket"
          label="Out-of-pocket (annual)"
          tip={TIPS['healthcare.medicare.outOfPocket']}
          type="currency"
          min={0}
          value={h.medicare.outOfPocket}
          onCommit={(v) =>
            updateScenario((d) => {
              d.healthcare.medicare.outOfPocket = v as number
            })
          }
        />
      </FieldRow>
    </Panel>
  )
}
