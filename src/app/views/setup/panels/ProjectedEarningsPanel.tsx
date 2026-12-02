import { Panel } from '@/app/components/fields.tsx'
import { DataGrid, type GridColumn } from '@/app/components/grid/DataGrid.tsx'
import { TIPS } from '@/app/tips.ts'
import { updateFile, useFile } from '@/state/scenario.ts'
import { personName, presentPeople } from '../people.ts'

type ProjRow = { year: number; wages: number; selfEmployment: number }

const projColumns: GridColumn<ProjRow>[] = [
  {
    id: 'year',
    header: 'Year',
    tip: TIPS['earnings.year'],
    type: 'integer',
    width: 70,
    min: 2000,
    max: 2100,
    get: (r) => r.year,
    set: (r, v) => ({ ...r, year: v as number }),
  },
  {
    id: 'wages',
    header: 'Wages',
    tip: TIPS['earnings.wages'],
    type: 'currency',
    width: 110,
    min: 0,
    get: (r) => r.wages,
    set: (r, v) => ({ ...r, wages: v as number }),
  },
  {
    id: 'se',
    header: 'Self-employment (net)',
    tip: TIPS['earnings.selfEmployment'],
    type: 'currency',
    width: 140,
    min: 0,
    get: (r) => r.selfEmployment,
    set: (r, v) => ({ ...r, selfEmployment: v as number }),
  },
]

/** Projected earnings [FR-INC-1]: each adult's expected wages and self-employment income, by year. */
export function ProjectedEarningsPanel() {
  const file = useFile()
  if (!file) return null
  const baseYear = Number(file.household.baseDate.slice(0, 4))
  const nextYear = (rows: { year: number }[]) => (rows.length ? Math.max(...rows.map((r) => r.year)) + 1 : baseYear)
  return (
    <Panel
      title="Projected earnings"
      description="Each adult’s expected wages and net self-employment income by year, shared by every scenario."
    >
      <div className="grid gap-4 md:grid-cols-2">
        {presentPeople(file).map((who) => {
          const rows = file.household.people[who]!.earnings
          return (
            <div key={who} className="grid content-start gap-1">
              <h3 className="font-medium text-xs">Projected earnings — {personName(file, who)}</h3>
              <DataGrid
                label={`Projected earnings ${who}`}
                rows={rows}
                columns={projColumns}
                newRow={() => ({ year: nextYear(rows), wages: 0, selfEmployment: 0 })}
                onChange={(r) =>
                  updateFile((f) => {
                    f.household.people[who]!.earnings = r
                  })
                }
              />
            </div>
          )
        })}
      </div>
    </Panel>
  )
}
