import { Link } from '@tanstack/react-router'
import { useState } from 'react'
import { DatePicker } from '@/app/components/DatePicker.tsx'
import { TipLabel } from '@/app/components/TipLabel.tsx'
import { usePersonLabels } from '@/app/views/setup/people.ts'
import { Checkbox } from '@/components/ui/checkbox'
import { Input } from '@/components/ui/input'
import type { Account } from '@/ledger/accounts/Account.ts'
import type { AcctTypeStr } from '@/ledger/accounts/AcctType.ts'
import { attrProblems } from '@/ledger/roles/attributes.ts'
import { type AttrSpec, type RoleDef, type RoleId, roleCatalog, rolesForType } from '@/ledger/roles/catalog.ts'
import type { RoleChangeImpact } from '@/ledger/roles/impact.ts'
import { amountToCents } from '@/lib/calculator.ts'
import { formatCents } from '@/lib/format.ts'

// The role parts of the account editor [FR-ROLE-5, FR-ROLE-6, FR-ROLE-9]: a role picker grouped by the catalog's
// sections, the role's attributes as fields, and the list of what a role change affects.

const selectClass = 'h-8 w-full min-w-0 rounded-md border bg-background px-2 text-sm disabled:opacity-50'

/** The roles of one account type, grouped by catalog section; Net Worth's fixed role is never offered. */
export function RolePicker(props: {
  id: string
  acctType: AcctTypeStr
  value: RoleId | ''
  onChange: (role: RoleId | '') => void
  disabled?: boolean
  /** Offer "None" (a category's default role). */
  noneLabel?: string
}) {
  const sections = new Map<string, RoleDef[]>()
  for (const role of rolesForType(props.acctType)) {
    if (role.fixed) continue
    sections.set(role.section, [...(sections.get(role.section) ?? []), role])
  }
  return (
    <select
      id={props.id}
      className={selectClass}
      disabled={props.disabled}
      value={props.value}
      onChange={(e) => props.onChange(e.target.value as RoleId | '')}
    >
      {props.noneLabel !== undefined && <option value="">{props.noneLabel}</option>}
      {[...sections].map(([section, roles]) => (
        <optgroup key={section} label={section}>
          {roles.map((r) => (
            <option key={r.id} value={r.id}>
              {r.label}
              {r.generic ? ' (not set)' : ''}
            </option>
          ))}
        </optgroup>
      ))}
    </select>
  )
}

function tipFor(spec: AttrSpec, role: RoleDef): string {
  return (
    spec.tip ??
    `The ${spec.label.toLowerCase()} of this ${role.label.toLowerCase()} account. Leave it blank if you don't know it yet.`
  )
}

/** One field per role attribute. `onChange` receives the whole attribute object (blank fields removed). */
export function AttrFields(props: {
  role: RoleId
  attrs: Record<string, unknown>
  onChange: (attrs: Record<string, unknown>) => void
  accounts: Account[]
  selfId: string
  disabled: boolean
}) {
  const role = roleCatalog[props.role]
  if (role.attrs.length === 0) return null
  const set = (key: string, value: unknown) => {
    const next = { ...props.attrs }
    if (value === undefined || value === '') delete next[key]
    else next[key] = value
    props.onChange(next)
  }
  const problems = attrProblems(props.role, props.attrs)
  return (
    <fieldset className="grid gap-2 rounded-md border p-2">
      <legend className="px-1 text-muted-foreground text-xs">{role.label} details</legend>
      {role.attrs.map((spec) => (
        <AttrField
          key={`${props.role}-${spec.key}`}
          spec={spec}
          role={role}
          value={props.attrs[spec.key]}
          onChange={(v) => set(spec.key, v)}
          accounts={props.accounts}
          selfId={props.selfId}
          disabled={props.disabled}
          problem={problems.find((p) => p.attr === spec.key)?.message}
        />
      ))}
    </fieldset>
  )
}

function AttrField(props: {
  spec: AttrSpec
  role: RoleDef
  value: unknown
  onChange: (value: unknown) => void
  accounts: Account[]
  selfId: string
  disabled: boolean
  problem: string | undefined
}) {
  const { spec, value, onChange, disabled } = props
  const id = `attr-${spec.key}`
  const people = usePersonLabels()
  const label = (
    <TipLabel htmlFor={id} tip={tipFor(spec, props.role)}>
      {spec.label}
      {spec.required ? '' : ' (optional)'}
    </TipLabel>
  )
  let control: React.ReactNode
  switch (spec.kind) {
    case 'owner':
      control = (
        <select
          id={id}
          className={selectClass}
          disabled={disabled}
          value={(value as string) ?? ''}
          onChange={(e) => onChange(e.target.value)}
        >
          <option value="">Not set</option>
          <option value="person1">{people.person1}</option>
          <option value="person2">{people.person2}</option>
          {spec.allowJoint && <option value="joint">Joint</option>}
        </select>
      )
      break
    case 'choice':
      control = (
        <select
          id={id}
          className={selectClass}
          disabled={disabled}
          value={(value as string) ?? ''}
          onChange={(e) => onChange(e.target.value)}
        >
          <option value="">Not set</option>
          {spec.options.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
      )
      break
    case 'indexing':
      control = (
        <select
          id={id}
          className={selectClass}
          disabled={disabled}
          value={typeof value === 'string' ? value : ''}
          onChange={(e) => onChange(e.target.value)}
        >
          <option value="">The role’s default ({String(props.role.indexing)})</option>
          <option value="inflation">Inflation</option>
          <option value="medical">Medical inflation</option>
          <option value="none">None</option>
        </select>
      )
      break
    case 'link': {
      const targets = props.accounts.filter((a) => a.id !== props.selfId && spec.roles.includes(a.role))
      control = (
        <select
          id={id}
          className={selectClass}
          disabled={disabled}
          value={(value as string) ?? ''}
          onChange={(e) => onChange(e.target.value)}
        >
          <option value="">
            {targets.length ? 'Not set' : `No ${spec.roles.map((r) => roleCatalog[r].label).join(' or ')} accounts yet`}
          </option>
          {targets.map((a) => (
            <option key={a.id} value={a.id}>
              {a.name}
            </option>
          ))}
          {typeof value === 'string' && !targets.some((a) => a.id === value) && (
            <option value={value}>(not a valid account)</option>
          )}
        </select>
      )
      break
    }
    case 'paycheck':
      return (
        <p className="text-sm">
          {spec.label}:{' '}
          <Link to="/setup/paychecks" className="underline">
            {value ? 'set up' : 'not set up yet'}, on the Paychecks page
          </Link>
        </p>
      )
    case 'pension-choice':
      return (
        <p className="text-sm">
          {spec.label}:{' '}
          <Link to="/setup/income" className="underline">
            {value ? 'entered' : 'none'}, on the Other income page
          </Link>
        </p>
      )
    case 'boolean':
      return (
        <div className="flex items-center gap-2">
          <Checkbox
            id={id}
            disabled={disabled}
            checked={value === true}
            onCheckedChange={(v) => onChange(v === true ? true : undefined)}
          />
          {label}
        </div>
      )
    case 'money':
      control = (
        <TextField
          id={id}
          disabled={disabled}
          shown={typeof value === 'number' ? formatCents(value) : ''}
          parse={(text) => {
            if (!text.trim()) return { value: undefined }
            const r = amountToCents(text)
            return 'cents' in r ? { value: r.cents } : { error: r.error }
          }}
          onChange={onChange}
        />
      )
      break
    case 'rate':
      control = (
        <TextField
          id={id}
          disabled={disabled}
          suffix="%"
          shown={typeof value === 'number' ? String(Math.round(value * 1e6) / 1e4) : ''}
          parse={(text) => {
            if (!text.trim()) return { value: undefined }
            const n = Number(text.replace('%', '').trim())
            return Number.isFinite(n)
              ? { value: Math.round(n * 1e4) / 1e6 }
              : { error: 'Enter a percentage, like 6.5.' }
          }}
          onChange={onChange}
        />
      )
      break
    case 'months':
      control = (
        <TextField
          id={id}
          disabled={disabled}
          shown={typeof value === 'number' ? String(value) : ''}
          parse={(text) => {
            if (!text.trim()) return { value: undefined }
            const n = Number(text)
            return Number.isInteger(n) ? { value: n } : { error: 'Enter a whole number of months.' }
          }}
          onChange={onChange}
        />
      )
      break
    case 'date':
      control = (
        <DatePicker
          id={id}
          inputClassName="h-8"
          optional
          disabled={disabled}
          value={(value as string) ?? ''}
          onChange={(v) => onChange(v)}
        />
      )
      break
    case 'text':
      control = (
        <TextField
          id={id}
          disabled={disabled}
          shown={(value as string) ?? ''}
          parse={(text) => ({ value: text.trim() || undefined })}
          onChange={onChange}
        />
      )
      break
  }
  return (
    <div className="grid gap-1">
      {label}
      {control}
      {props.problem && <p className="text-destructive text-xs">{props.problem}</p>}
    </div>
  )
}

/** A text input that parses on blur (and Enter), showing the parse error until fixed. */
function TextField(props: {
  id: string
  disabled: boolean
  shown: string
  suffix?: string
  parse: (text: string) => { value: unknown } | { error: string }
  onChange: (value: unknown) => void
}) {
  const [text, setText] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  /** False when the text doesn't parse. */
  const commit = (): boolean => {
    if (text === null) return true
    const r = props.parse(text)
    if ('error' in r) {
      setError(r.error)
      return false
    }
    setError(null)
    setText(null)
    props.onChange(r.value)
    return true
  }
  return (
    <div className="grid gap-0.5">
      <div className="flex items-center gap-1">
        <Input
          id={props.id}
          className="h-8"
          disabled={props.disabled}
          value={text ?? props.shown}
          aria-invalid={error ? true : undefined}
          onChange={(e) => setText(e.target.value)}
          onBlur={() => void commit()}
          onKeyDown={(e) => {
            // Enter also submits the form, unless the text doesn't parse.
            if (e.key === 'Enter' && !commit()) e.preventDefault()
          }}
        />
        {props.suffix && <span className="text-muted-foreground text-sm">{props.suffix}</span>}
      </div>
      {error && <p className="text-destructive text-xs">{error}</p>}
    </div>
  )
}

/** What a role change affects, shown before it's applied [FR-ROLE-9]. */
export function RoleImpactNotice({ impact, to }: { impact: RoleChangeImpact; to: RoleId }) {
  const label = roleCatalog[to].label
  return (
    <div role="alert" className="grid gap-1 rounded-md border border-warning bg-warning/10 p-2 text-sm">
      <p className="font-medium">Change the role to {label}?</p>
      <p className="text-muted-foreground">Past transactions stay as they are.</p>
      {impact.dropped.length > 0 && <p>It drops: {impact.dropped.map((d) => d.label.toLowerCase()).join(', ')}.</p>}
      {impact.linkedFrom
        .filter((l) => l.compatible)
        .map((l) => (
          <p key={l.acctId}>
            {l.name} still links to it as its {l.label.toLowerCase()}.
          </p>
        ))}
      {impact.incompatible.map((text) => (
        <p key={text} className="text-destructive">
          {text} It stays, flagged in the role map, until you fix it.
        </p>
      ))}
      {impact.missing.length > 0 && (
        <p>
          {label} needs: {impact.missing.map((m) => m.label.toLowerCase()).join(', ')}.
        </p>
      )}
    </div>
  )
}

/** True when a role change affects anything worth confirming. */
export function impactNeedsConfirm(impact: RoleChangeImpact): boolean {
  return impact.dropped.length > 0 || impact.linkedFrom.length > 0 || impact.incompatible.length > 0
}
