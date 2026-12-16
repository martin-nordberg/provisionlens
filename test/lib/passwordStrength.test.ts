import { describe, expect, test } from 'bun:test'
import { wordlist } from '@scure/bip39/wordlists/english.js'
import { MIN_PASSWORD_LENGTH, passwordStrength, suggestPassphrase } from '@/lib/passwordStrength.ts'

// S3 (code review 2026-12-15): a file's password is guessed at offline, so the dialogs ask for at least 10 characters
// and show a rough strength.

describe('password strength', () => {
  test('under the minimum is too short, whatever it is', () => {
    expect(MIN_PASSWORD_LENGTH).toBe(10)
    expect(passwordStrength('Xy7#q').label).toBe('Too short')
    expect(passwordStrength('Xy7#qLm2!').label).toBe('Too short')
  })

  test('common passwords, repeats and runs are weak however long', () => {
    expect(passwordStrength('password123').label).toBe('Weak')
    expect(passwordStrength('aaaaaaaaaaaa').label).toBe('Weak')
    expect(passwordStrength('abcdefghijkl').label).toBe('Weak')
    expect(passwordStrength('1234567890').label).toBe('Weak')
  })

  test('longer and more varied is stronger; several words are strong', () => {
    expect(passwordStrength('correct horse').score).toBeGreaterThanOrEqual(2)
    expect(passwordStrength('correct horse battery staple').label).toBe('Strong')
    expect(passwordStrength('Tr0ub4dor&3x').score).toBeGreaterThanOrEqual(2)
  })

  test('a suggested passphrase is five words from the list, and strong', () => {
    const phrase = suggestPassphrase(wordlist)
    const words = phrase.split('-')
    expect(words).toHaveLength(5)
    for (const w of words) expect(wordlist).toContain(w)
    expect(passwordStrength(phrase).label).toBe('Strong')
    expect(suggestPassphrase(wordlist)).not.toBe(phrase)
  })
})
