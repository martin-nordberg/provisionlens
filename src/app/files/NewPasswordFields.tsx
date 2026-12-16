import { wordlist } from '@scure/bip39/wordlists/english.js'
import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { MIN_PASSWORD_LENGTH, passwordStrength, suggestPassphrase } from '@/lib/passwordStrength.ts'

// A new password and its confirmation, with a strength meter and a suggested passphrase [FR-STO-5; code review
// 2026-12-15, S3]. Shared by the new file, set-password and turn-on-encryption dialogs.

const BAR = ['bg-destructive', 'bg-destructive', 'bg-amber-500', 'bg-emerald-600'] as const

export function newPasswordReady(password: string, confirm: string): boolean {
  return password.length >= MIN_PASSWORD_LENGTH && password === confirm
}

export function NewPasswordFields(props: {
  idPrefix: string
  passwordLabel: string
  confirmLabel: string
  description: string
  password: string
  confirm: string
  onChange: (password: string, confirm: string) => void
}) {
  const { idPrefix, password, confirm, onChange } = props
  const [shown, setShown] = useState<string | null>(null)
  const mismatch = confirm.length > 0 && password !== confirm
  const strength = passwordStrength(password)
  const suggest = () => {
    const phrase = suggestPassphrase(wordlist)
    setShown(phrase)
    onChange(phrase, phrase)
  }
  return (
    <div className="grid gap-3">
      <div className="grid gap-1">
        <Label htmlFor={`${idPrefix}-password`}>{props.passwordLabel}</Label>
        <Input
          id={`${idPrefix}-password`}
          type="password"
          autoComplete="new-password"
          aria-description={props.description}
          value={password}
          onChange={(e) => {
            setShown(null)
            onChange(e.target.value, confirm)
          }}
        />
        {password.length > 0 && (
          <div className="grid gap-1" data-testid="password-strength">
            <div className="flex gap-1" aria-hidden>
              {[1, 2, 3].map((n) => (
                <span
                  key={n}
                  className={`h-1 flex-1 rounded ${strength.score >= n ? BAR[strength.score] : 'bg-muted'}`}
                />
              ))}
            </div>
            <p className="text-muted-foreground text-xs" aria-live="polite">
              {strength.label}
              {strength.score === 0
                ? `: use at least ${MIN_PASSWORD_LENGTH} characters.`
                : strength.score < 3
                  ? ': anyone who copies the file can try passwords as fast as their computer allows. Longer is better: several unrelated words.'
                  : '.'}
            </p>
          </div>
        )}
      </div>
      <div className="grid gap-1">
        <Label htmlFor={`${idPrefix}-confirm`}>{props.confirmLabel}</Label>
        <Input
          id={`${idPrefix}-confirm`}
          type="password"
          autoComplete="new-password"
          aria-description="Type the password again, to catch typing mistakes."
          value={confirm}
          onChange={(e) => onChange(password, e.target.value)}
        />
        {mismatch && <p className="text-destructive text-xs">The passwords don't match.</p>}
      </div>
      <div className="grid gap-1">
        <Button type="button" variant="link" className="h-auto justify-start px-0" onClick={suggest}>
          Suggest a passphrase
        </Button>
        {shown && (
          <p className="text-sm">
            <span className="text-muted-foreground">Write it down somewhere safe: </span>
            <code data-testid="suggested-passphrase" className="font-mono">
              {shown}
            </code>
          </p>
        )}
      </div>
    </div>
  )
}
