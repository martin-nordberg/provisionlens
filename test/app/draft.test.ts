import { describe, expect, test } from 'bun:test'
import { sameValue } from '@/app/ledger/draft.ts'

// P12.3 [FR-LED-3]: a detail form's draft compares to the stored item whatever the stored key order.

describe('sameValue', () => {
  test('objects with the same entries in another order are the same', () => {
    expect(sameValue({ owner: 'person1', costBasis: 250000 }, { costBasis: 250000, owner: 'person1' })).toBe(true)
    expect(sameValue({ a: { y: 1, x: 2 } }, { a: { x: 2, y: 1 } })).toBe(true)
  })

  test('different values, or arrays in another order, differ', () => {
    expect(sameValue({ costBasis: 250000 }, { costBasis: 25000 })).toBe(false)
    expect(sameValue(['a', 'b'], ['b', 'a'])).toBe(false)
    expect(sameValue('Checking', 'Checking ')).toBe(false)
  })
})
