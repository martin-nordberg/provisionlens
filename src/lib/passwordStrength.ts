// Password guidance for a file's password [FR-STO-5; code review 2026-12-15, S3]. The file can be copied and guessed
// at offline, so a long passphrase matters more than symbols. A rough estimate of the bits a guesser must search: the
// character pool's size over a length with repeats and runs (aaaa, abcd, 1234) counted once, and nothing for a
// password on the short list of the most common ones. Offline and small, unlike a full zxcvbn dictionary.

/** The shortest password accepted. */
export const MIN_PASSWORD_LENGTH = 10

export type PasswordStrength = {
  /** 0 too short, 1 weak, 2 fair, 3 strong. */
  score: 0 | 1 | 2 | 3
  label: 'Too short' | 'Weak' | 'Fair' | 'Strong'
  /** Estimated bits of entropy. */
  bits: number
}

const COMMON = new Set([
  'password',
  'password1',
  'password12',
  'password123',
  'passw0rd',
  'qwerty',
  'qwertyuiop',
  'qwerty123',
  '1234567890',
  '0987654321',
  '1q2w3e4r5t',
  'iloveyou',
  'letmein',
  'welcome',
  'welcome1',
  'admin',
  'changeme',
  'sunshine',
  'princess',
  'football',
  'baseball',
  'dragon',
  'monkey',
  'trustno1',
  'abc123',
])

/** The length a guesser effectively faces: a repeated character or a run up or down the alphabet counts once. */
function effectiveLength(s: string): number {
  let n = 0
  for (let i = 0; i < s.length; i++) {
    if (i > 0) {
      const step = s.charCodeAt(i) - s.charCodeAt(i - 1)
      if (step === 0 || step === 1 || step === -1) continue
    }
    n++
  }
  return n
}

function poolSize(s: string): number {
  let pool = 0
  if (/[a-z]/.test(s)) pool += 26
  if (/[A-Z]/.test(s)) pool += 26
  if (/[0-9]/.test(s)) pool += 10
  if (/[^a-zA-Z0-9]/.test(s)) pool += 33
  return pool
}

export function passwordStrength(password: string): PasswordStrength {
  const bare = password.toLowerCase().replace(/[^a-z0-9]/g, '')
  const common = COMMON.has(bare) || COMMON.has(bare.replace(/\d+$/, ''))
  const bits = common ? 0 : effectiveLength(password) * Math.log2(Math.max(1, poolSize(password)))
  if (password.length < MIN_PASSWORD_LENGTH) return { score: 0, label: 'Too short', bits }
  if (bits < 50) return { score: 1, label: 'Weak', bits }
  if (bits < 70) return { score: 2, label: 'Fair', bits }
  return { score: 3, label: 'Strong', bits }
}

/** A passphrase of random words from the recovery key's list (2,048 words, 11 bits each): five words, 55 bits. */
export function suggestPassphrase(words: readonly string[], count = 5): string {
  const picks = crypto.getRandomValues(new Uint32Array(count))
  return Array.from(picks, (x) => words[x % words.length]).join('-')
}
