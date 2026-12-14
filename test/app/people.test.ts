import { describe, expect, test } from 'bun:test'
import { nameColumns, nameOptions, ownerOptions, personLabels, withNames } from '@/app/views/setup/people.ts'

// The adults are called by name wherever the UI would say "Person 1" or "Person 2" (UI issues, 2026-12-14).

const household = { people: { person1: { name: 'Pat' }, person2: { name: ' ' } } } as never

describe('person labels', () => {
  test('names, with Person 2 for an unnamed adult and without a plan', () => {
    expect(personLabels({ household })).toEqual({ person1: 'Pat', person2: 'Person 2', joint: 'Joint' })
    expect(personLabels(null).person1).toBe('Person 1')
  })

  test('labels, options and columns take the names', () => {
    const labels = { person1: 'Pat', person2: 'Sam', joint: 'Joint' }
    expect(withNames('Retirement year (Person 1)', labels)).toBe('Retirement year (Pat)')
    expect(withNames('Death age — Person 2', labels)).toBe('Death age — Sam')
    expect(ownerOptions(labels).map((o) => o.label)).toEqual(['Pat', 'Sam', 'Joint'])
    expect(ownerOptions(labels, false)).toHaveLength(2)
    expect(
      nameOptions(
        [
          { value: 'person2', label: 'Person 2' },
          { value: 'joint', label: 'Joint' },
        ],
        labels,
      ),
    ).toEqual([
      { value: 'person2', label: 'Sam' },
      { value: 'joint', label: 'Joint' },
    ])
    const [owner, other] = nameColumns(
      [{ id: 'owner', options: [{ value: 'person1', label: 'Person 1' }] }, { id: 'name' }],
      labels,
    )
    expect(owner?.options?.[0]?.label).toBe('Pat')
    expect(other).toEqual({ id: 'name' })
  })
})
