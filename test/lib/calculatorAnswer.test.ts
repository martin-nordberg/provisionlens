import { describe, expect, test } from 'bun:test'
import { calculatorAnswer } from '@/lib/calculator.ts'

// The calculator line's answer [FR-UI-38].

describe('calculatorAnswer', () => {
  test('to the cent, with separators shown and none copied', () => {
    expect(calculatorAnswer('2*300.45 + 567.12')).toEqual({ shown: '1,168.02', copied: '1168.02' })
    expect(calculatorAnswer('$1,200 / 4')).toEqual({ shown: '300.00', copied: '300.00' })
    expect(calculatorAnswer('-(5 - 12)')).toEqual({ shown: '7.00', copied: '7.00' })
  })

  test('more places only when the result has them, without float noise', () => {
    expect(calculatorAnswer('0.1 + 0.2')).toEqual({ shown: '0.30', copied: '0.30' })
    expect(calculatorAnswer('1 / 8')).toEqual({ shown: '0.125', copied: '0.125' })
    expect(calculatorAnswer('10 / 3')).toEqual({ shown: '3.3333333333', copied: '3.3333333333' })
  })

  test('nothing for an empty line, a message for a bad one', () => {
    expect(calculatorAnswer('  ')).toBeNull()
    expect(calculatorAnswer('2 +')).toEqual({ error: 'The expression is incomplete.' })
    expect(calculatorAnswer('5 / 0')).toEqual({ error: 'Division by zero.' })
    expect(calculatorAnswer('2 x 3')).toMatchObject({ error: expect.stringContaining('Unexpected') })
  })
})
