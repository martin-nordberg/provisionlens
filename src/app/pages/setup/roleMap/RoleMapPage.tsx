import { Link } from '@tanstack/react-router'
import { useMemo, useState } from 'react'
import { PanelHeader } from '@/app/components/fields.tsx'
import { TipLabel } from '@/app/components/TipLabel.tsx'
import { HEAD, HEAD_ROW, ROW, TABLE, tdClass, thClass } from '@/app/components/table/tableStyles.ts'
import { runCommand, useAccounts, useCategories, useEditable } from '@/app/ledger/ledgerData.ts'
import { usePersonLabels } from '@/app/views/setup/people.ts'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import type { AccountCategory } from '@/ledger/accountCategories/AccountCategory.ts'
import type { Account } from '@/ledger/accounts/Account.ts'
import { attrsForRole } from '@/ledger/roles/attributes.ts'
import { type Owner, type RoleDef, type RoleId, roleCatalog, roles } from '@/ledger/roles/catalog.ts'
import { type RoleSuggestion, suggestRoles } from '@/ledger/roles/suggest.ts'
import { defaultHouseholdShape, type RoleIssue, validateRoles } from '@/ledger/roles/validate.ts'
import { cn } from '@/lib/utils'
import { roleAccount } from '../accounts/AccountsPage.tsx'

// Setup › Role map [FR-ROLE-10]: each role with the accounts that fill it; missing required roles and duplicates
// of "one" roles, each with a fix; generic-role accounts whose names suggest a specific role, for the user to
// confirm; missing facts and bad links, which
// open the account editor.

export function RoleMapPage() {
  return (
    <div className="flex h-full flex-col gap-3">
      <PanelHeader title="Role map" description="What each account is, and what’s missing." />
      <RoleMap />
    </div>
  )
}

function categoryPath(categories: AccountCategory[], parentCtgId: string): string[] {
  const path: string[] = []
  for (let c = categories.find((x) => x.id === parentCtgId); c; c = categories.find((x) => x.id === c?.parentCtgId)) {
    path.unshift(c.name)
  }
  return path
}

function RoleMap() {
  const accounts = useAccounts()
  const categories = useCategories()
  const editable = useEditable()
  const [showEmpty, setShowEmpty] = useState(false)
  const people = usePersonLabels()
  const issues = useMemo(
    () =>
      validateRoles(accounts.map(roleAccount), {
        ...defaultHouseholdShape,
        names: { person1: people.person1, person2: people.person2 },
      }),
    [accounts, people.person1, people.person2],
  )
  const suggestions = useMemo(
    () =>
      suggestRoles(accounts.map((a) => ({ ...roleAccount(a), categoryPath: categoryPath(categories, a.parentCtgId) }))),
    [accounts, categories],
  )
  const byId = new Map<string, Account>(accounts.map((a) => [a.id, a]))
  const problems = issues.filter((i) => i.severity === 'error')
  const warnings = issues.filter((i) => i.severity === 'warning')

  const accept = (s: RoleSuggestion) => {
    const acct = byId.get(s.acctId)
    if (!acct) return Promise.resolve(false)
    return runCommand('accounts', 'patchAccount', {
      id: acct.id,
      role: s.role,
      roleAttrs: attrsForRole(s.role, acct.roleAttrs),
    })
  }
  const acceptAll = async () => {
    for (const s of suggestions) if (!(await accept(s))) return
  }

  return (
    <div className="flex max-w-4xl flex-col gap-6">
      <p className="text-sm" data-testid="role-map-summary">
        {problems.length === 0 && warnings.length === 0 && suggestions.length === 0
          ? 'Every account has a role, and nothing is missing.'
          : [
              count(problems.length, 'problem'),
              count(warnings.length, 'missing detail'),
              count(suggestions.length, 'suggested role'),
            ]
              .filter(Boolean)
              .join(', ')}
      </p>

      {problems.length > 0 && (
        <section aria-labelledby="rm-problems" className="flex flex-col gap-2">
          <h3 id="rm-problems" className="font-medium">
            Problems
          </h3>
          <ul className="flex flex-col gap-2">
            {problems.map((issue) => (
              <IssueRow key={issueKey(issue)} issue={issue} accounts={accounts} byId={byId} editable={editable} />
            ))}
          </ul>
        </section>
      )}

      {suggestions.length > 0 && (
        <section aria-labelledby="rm-suggestions" className="flex flex-col gap-2">
          <div className="flex items-center gap-3">
            <h3 id="rm-suggestions" className="font-medium">
              Suggested roles
            </h3>
            <Button size="sm" variant="outline" disabled={!editable} onClick={() => void acceptAll()}>
              Accept all
            </Button>
          </div>
          <p className="text-muted-foreground text-xs">
            These accounts have a generic role, but their names suggest a specific one. Accept the ones that are right.
          </p>
          <ul aria-label="Suggested roles" className="flex flex-col divide-y rounded-md border text-sm">
            {suggestions.map((s) => {
              const acct = byId.get(s.acctId)
              if (!acct) return null
              return (
                <li key={s.acctId} aria-label={acct.name} className="flex items-center gap-3 p-2">
                  <AccountLink account={acct} />
                  <span className="text-muted-foreground">→</span>
                  <span className="flex-1">
                    {roleCatalog[s.role].label} <span className="text-muted-foreground text-xs">(“{s.because}”)</span>
                  </span>
                  <Button size="sm" disabled={!editable} onClick={() => void accept(s)}>
                    Accept
                  </Button>
                </li>
              )
            })}
          </ul>
        </section>
      )}

      {warnings.length > 0 && (
        <section aria-labelledby="rm-warnings" className="flex flex-col gap-2">
          <h3 id="rm-warnings" className="font-medium">
            Missing details
          </h3>
          <ul className="flex flex-col gap-1 text-sm">
            {warnings.map((issue) => (
              <IssueRow key={issueKey(issue)} issue={issue} accounts={accounts} byId={byId} editable={editable} />
            ))}
          </ul>
        </section>
      )}

      <section aria-labelledby="rm-roles" className="flex flex-col gap-2">
        <div className="flex items-center gap-3">
          <h3 id="rm-roles" className="font-medium">
            Roles
          </h3>
          <div className="flex items-center gap-2">
            <Checkbox id="rm-show-empty" checked={showEmpty} onCheckedChange={(v) => setShowEmpty(v === true)} />
            <TipLabel
              htmlFor="rm-show-empty"
              tip="Also list the roles no account has yet, to see everything the app can plan for."
            >
              Show roles with no accounts
            </TipLabel>
          </div>
        </div>
        <RoleTable accounts={accounts} showEmpty={showEmpty} />
      </section>
    </div>
  )
}

function count(n: number, noun: string): string {
  return n === 0 ? '' : `${n} ${noun}${n === 1 ? '' : 's'}`
}

function issueKey(issue: RoleIssue): string {
  return `${issue.code}-${issue.role ?? ''}-${issue.owner ?? ''}-${issue.attr ?? ''}-${issue.acctIds.join(',')}`
}

function AccountLink({ account }: { account: Account }) {
  const type = account.acctType === 'EQUITY' ? 'ASSET' : account.acctType
  return (
    <Link to="/setup/accounts" search={{ type, select: account.id }} className="font-medium hover:underline">
      {account.name}
    </Link>
  )
}

function IssueRow({
  issue,
  accounts,
  byId,
  editable,
}: {
  issue: RoleIssue
  accounts: Account[]
  byId: Map<string, Account>
  editable: boolean
}) {
  return (
    <li className="flex flex-col gap-1 rounded-md border p-2 text-sm" data-code={issue.code}>
      <p>{issue.message}</p>
      {issue.code === 'missing-required' && issue.role && (
        <AssignRole role={issue.role} owner={issue.owner} accounts={accounts} editable={editable} />
      )}
      {issue.code !== 'missing-required' && issue.acctIds.length > 0 && (
        <p className="flex flex-wrap gap-3 text-xs">
          Edit:
          {issue.acctIds.map((id) => {
            const acct = byId.get(id)
            return acct ? <AccountLink key={id} account={acct} /> : null
          })}
        </p>
      )}
    </li>
  )
}

/** Fixes a missing required role by giving it to an existing account of the right type. */
function AssignRole({
  role,
  owner,
  accounts,
  editable,
}: {
  role: RoleId
  owner: Owner | undefined
  accounts: Account[]
  editable: boolean
}) {
  const ownerLabel = usePersonLabels()
  const def = roleCatalog[role]
  // Accounts with a generic role first: they're the likely candidates.
  const candidates = accounts
    .filter((a) => a.acctType === def.acctType && !roleCatalog[a.role].fixed)
    .sort((a, b) => Number(roleCatalog[b.role].generic) - Number(roleCatalog[a.role].generic))
  const [acctId, setAcctId] = useState(candidates[0]?.id ?? '')
  const id = `assign-${role}-${owner ?? 'all'}`
  if (candidates.length === 0) {
    return (
      <p className="text-muted-foreground text-xs">
        Add a {def.acctType.toLowerCase()} account for it in{' '}
        <Link to="/setup/accounts" search={{ type: def.acctType as 'ASSET' }} className="underline">
          Accounts and categories
        </Link>
        .
      </p>
    )
  }
  const assign = () => {
    const acct = accounts.find((a) => a.id === acctId)
    if (!acct) return
    const attrs = { ...attrsForRole(role, acct.roleAttrs), ...(owner ? { owner } : {}) }
    void runCommand('accounts', 'patchAccount', { id: acct.id, role, roleAttrs: attrs })
  }
  return (
    <div className="flex flex-wrap items-center gap-2">
      <TipLabel
        htmlFor={id}
        tip={`The account that is the household’s ${def.label.toLowerCase()} account${owner ? ` for ${ownerLabel[owner]}` : ''}.`}
      >
        Use
      </TipLabel>
      <select
        id={id}
        className="h-8 rounded-md border bg-background px-2 text-sm"
        disabled={!editable}
        value={acctId}
        onChange={(e) => setAcctId(e.target.value)}
      >
        {candidates.map((a) => (
          <option key={a.id} value={a.id}>
            {a.name}
            {roleCatalog[a.role].generic ? '' : ` (now ${roleCatalog[a.role].label})`}
          </option>
        ))}
      </select>
      <Button size="sm" disabled={!editable || !acctId} onClick={assign}>
        Make it {def.label}
        {owner ? ` for ${ownerLabel[owner]}` : ''}
      </Button>
    </div>
  )
}

function RoleTable({ accounts, showEmpty }: { accounts: Account[]; showEmpty: boolean }) {
  const ownerLabel = usePersonLabels()
  const holders = new Map<RoleId, Account[]>()
  for (const a of accounts) holders.set(a.role, [...(holders.get(a.role) ?? []), a])
  const sections = new Map<string, RoleDef[]>()
  for (const role of roles) {
    if (!showEmpty && !holders.has(role.id)) continue
    sections.set(role.section, [...(sections.get(role.section) ?? []), role])
  }
  return (
    <table aria-label="Roles and their accounts" className={TABLE.report}>
      <thead className={HEAD.report}>
        <tr className={HEAD_ROW}>
          <th className={thClass('report')}>Role</th>
          <th className={thClass('report')}>How many</th>
          <th className={thClass('report')}>Accounts</th>
        </tr>
      </thead>
      {[...sections].map(([section, defs]) => (
        <tbody key={section}>
          <tr>
            <th colSpan={3} scope="colgroup" className="pt-3 pb-1 text-left font-medium text-xs">
              {section}
            </th>
          </tr>
          {defs.map((role) => (
            <tr key={role.id} className={cn(ROW.report, 'align-top')} data-role={role.id}>
              <td className={tdClass('report')}>
                {role.label}
                {role.generic && <span className="text-muted-foreground text-xs"> (generic)</span>}
              </td>
              <td className={cn(tdClass('report'), 'text-muted-foreground text-xs')}>
                {
                  {
                    one: 'One',
                    'per-person': 'One per person',
                    'shared-or-per-person': 'One shared, or one per person',
                    many: 'Any',
                  }[role.cardinality]
                }
              </td>
              <td className={tdClass('report')}>
                {(holders.get(role.id) ?? []).map((a, i) => (
                  <span key={a.id}>
                    {i > 0 && ', '}
                    {a.role === 'net-worth' ? a.name : <AccountLink account={a} />}
                    {typeof a.roleAttrs.owner === 'string' && (
                      <span className="text-muted-foreground text-xs"> ({ownerLabel[a.roleAttrs.owner as Owner]})</span>
                    )}
                  </span>
                ))}
                {!holders.has(role.id) && <span className="text-muted-foreground">—</span>}
              </td>
            </tr>
          ))}
        </tbody>
      ))}
    </table>
  )
}
