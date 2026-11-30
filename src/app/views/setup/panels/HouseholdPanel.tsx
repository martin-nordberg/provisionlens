import { Field, FieldRow, Panel, SelectField } from '@/app/components/fields.tsx'
import { DataGrid, type GridColumn } from '@/app/components/grid/DataGrid.tsx'
import { TIPS } from '@/app/tips.ts'
import { Button } from '@/components/ui/button'
import { plannedStates, supportedStates } from '@/engine/tax/state/index.ts'
import type { DependentT } from '@/schema/model.ts'
import { updateFile, useFile } from '@/state/scenario.ts'
import { person2Uses, personName, type Who } from '../people.ts'

type DependentRow = DependentT

const dependentColumns: GridColumn<DependentRow>[] = [
  {
    id: 'name',
    header: 'Name',
    tip: TIPS['dependents.name'],
    type: 'text',
    width: 140,
    get: (r) => r.name,
    set: (r, v) => ({ ...r, name: v as string }),
  },
  {
    id: 'birthDate',
    header: 'Birth date',
    tip: TIPS['dependents.birthDate'],
    type: 'date',
    width: 110,
    get: (r) => r.birthDate,
    set: (r, v) => ({ ...r, birthDate: v as string }),
  },
  {
    id: 'qualifying',
    header: 'Tax dependent',
    tip: TIPS['dependents.qualifying'],
    type: 'boolean',
    width: 100,
    get: (r) => r.qualifying,
    set: (r, v) => ({ ...r, qualifying: v as boolean }),
  },
  {
    id: 'student',
    header: 'Full-time student',
    tip: TIPS['dependents.student'],
    type: 'boolean',
    width: 120,
    get: (r) => r.student,
    set: (r, v) => ({ ...r, student: v as boolean }),
  },
  {
    id: 'endAge',
    header: 'Dependent until age',
    tip: TIPS['dependents.endAge'],
    type: 'integer',
    width: 130,
    min: 1,
    max: 30,
    optional: true,
    get: (r) => r.endAge,
    set: (r, v) => ({ ...r, endAge: v as number | undefined }),
  },
]

const stateOptions = supportedStates.map((s) => ({ value: s.code, label: s.name }))

type MoveRow = { date: string; state: string }
const moveColumns: GridColumn<MoveRow>[] = [
  {
    id: 'date',
    header: 'Moving (month)',
    tip: TIPS['moves.date'],
    type: 'yearMonth',
    width: 120,
    get: (r) => r.date,
    set: (r, v) => ({ ...r, date: v as string }),
  },
  {
    id: 'state',
    header: 'To',
    tip: TIPS['moves.state'],
    type: 'select',
    width: 160,
    options: stateOptions,
    get: (r) => r.state,
    set: (r, v) => ({ ...r, state: v as string }),
  },
]

const sexes = [
  { value: 'male' as const, label: 'Male' },
  { value: 'female' as const, label: 'Female' },
]

/** Household facts [FR-HH-1, FR-HH-2]: one or two adults (two are married), the base date and the IRMAA lookback. */
export function HouseholdPanel() {
  const file = useFile()
  if (!file) return null
  const { household: h } = file
  const uses = person2Uses(file)
  const person = (who: Who) => {
    const p = h.people[who]!
    return (
      <FieldRow>
        <Field
          label="Name"
          tip={TIPS['household.name']}
          type="text"
          value={p.name}
          onCommit={(v) =>
            updateFile((f) => {
              f.household.people[who]!.name = v as string
            })
          }
        />
        <Field
          label="Birth date"
          tip={TIPS['household.birthDate']}
          type="date"
          value={p.birthDate}
          onCommit={(v) =>
            updateFile((f) => {
              f.household.people[who]!.birthDate = v as string
            })
          }
        />
        <SelectField
          label="Sex (for life-expectancy tables)"
          tip={TIPS['household.sex']}
          value={p.sex}
          options={sexes}
          onChange={(v) =>
            updateFile((f) => {
              f.household.people[who]!.sex = v
            })
          }
        />
      </FieldRow>
    )
  }
  return (
    <Panel title="Household" description="Facts shared by every scenario. Two adults in one file are married.">
      <FieldRow>
        <Field
          label="Base date (month)"
          tip={TIPS['household.baseDate']}
          type="yearMonth"
          value={h.baseDate}
          onCommit={(v) =>
            updateFile((f) => {
              f.household.baseDate = (v as string) < '2027-01' ? '2027-01' : (v as string)
            })
          }
        />
        <SelectField
          label="State of residence"
          tip={TIPS['household.state']}
          value={h.state}
          options={stateOptions}
          onChange={(v) =>
            updateFile((f) => {
              f.household.state = v
            })
          }
        />
      </FieldRow>
      <h3 className="font-medium text-xs">{personName(file, 'person1')}</h3>
      {person('person1')}
      {h.people.person2 ? (
        <>
          <div className="flex items-center gap-2">
            <h3 className="font-medium text-xs">{personName(file, 'person2')}</h3>
            <Button
              size="sm"
              variant="ghost"
              className="h-6 text-xs"
              disabled={uses.length > 0}
              title={
                uses.length > 0
                  ? `Move Person 2’s ${uses.join(', ')} to Person 1 first.`
                  : 'Make this a one-adult household.'
              }
              onClick={() =>
                updateFile((f) => {
                  delete f.household.people.person2
                })
              }
            >
              Remove
            </Button>
          </div>
          {person('person2')}
        </>
      ) : (
        <div>
          <Button
            size="sm"
            variant="outline"
            onClick={() =>
              updateFile((f) => {
                const p1 = f.household.people.person1
                f.household.people.person2 = {
                  name: 'Person 2',
                  birthDate: p1.birthDate,
                  sex: p1.sex === 'male' ? 'female' : 'male',
                  ss: { status: 'not_claiming' },
                  earningsRecord: [],
                  earnings: [],
                }
              })
            }
          >
            Add Person 2 (spouse)
          </Button>
        </div>
      )}
      <h3 className="font-medium text-xs">Moves</h3>
      <DataGrid
        label="Moves"
        rows={h.moves}
        columns={moveColumns}
        newRow={() => ({ date: `${Number(h.baseDate.slice(0, 4)) + 5}-06`, state: h.state })}
        onChange={(rows) =>
          updateFile((f) => {
            f.household.moves = rows
          })
        }
      />
      <p className="text-muted-foreground text-xs">
        After a move, state tax follows the new state from January 1 of the next year. Only states whose tax rules are
        in the app can be chosen: South Carolina and states without income tax; {plannedStates.join(', ')} come next.
      </p>
      <h3 className="font-medium text-xs">Dependents</h3>
      <DataGrid
        label="Dependents"
        rows={h.dependents}
        columns={dependentColumns}
        newRow={() => ({
          name: 'Child',
          birthDate: `${h.baseDate.slice(0, 4)}-06-01`,
          qualifying: true,
          student: false,
        })}
        onChange={(rows) =>
          updateFile((f) => {
            f.household.dependents = rows
          })
        }
      />
      <p className="text-muted-foreground text-xs">
        Planned children can have future birth dates. A dependent counts until 18 (24 for a full-time student) unless an
        age is given; they make a single adult head of household and bring the child tax credit.
      </p>
      <h3 className="font-medium text-xs">IRMAA lookback (actual MAGI before the model starts)</h3>
      <FieldRow>
        {[0, 1].map((k) => {
          const year = String(Number(h.baseDate.slice(0, 4)) - 2 + k)
          return (
            <Field
              key={year}
              label={`${year} MAGI`}
              tip={TIPS['household.priorMagi']}
              type="currency"
              optional
              value={h.priorMagi[year]}
              onCommit={(v) =>
                updateFile((f) => {
                  if (v === undefined) delete f.household.priorMagi[year]
                  else f.household.priorMagi[year] = v as number
                })
              }
            />
          )
        })}
      </FieldRow>
    </Panel>
  )
}
