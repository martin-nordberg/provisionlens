import type { AcctTypeStr } from '@/ledger/accounts/AcctType.ts'
import { attrProblems, type RoleAttrs } from '@/ledger/roles/attributes.ts'
import { isRoleId, type Owner, type RoleDef, type RoleId, roleCatalog } from '@/ledger/roles/catalog.ts'

// Validating a household's roles [FR-ROLE-3, FR-ROLE-10, NFR-TEST-15]: every account's role fits its type and its
// attributes fit the role; "one" roles have at most one account and per-person roles one per person (or, for payroll taxes, one shared account); the roles
// the household needs are present; required facts are filled in; links point at accounts in the right roles.
// Problems are reported, never refused: the role map and the warnings panel show them [D: OQ-ROLE-5].

/** What validation needs to know about an account. */
export interface RoleAccount {
  id: string
  name: string
  acctType: AcctTypeStr
  role: string
  attrs: RoleAttrs
}

/** What validation needs to know about the household (from the planning document once it exists, P6). */
export interface HouseholdShape {
  adults: 1 | 2
  /** The state of residence taxes income (SC does), so earners need a state income tax account. */
  stateIncomeTax: boolean
  /** What the messages call the adults; "Person 1" and "Person 2" without names. */
  names?: { person1: string; person2: string }
}

export const defaultHouseholdShape: HouseholdShape = { adults: 2, stateIncomeTax: true }

export type RoleIssueCode =
  | 'unknown-role'
  | 'wrong-type'
  | 'fixed-role'
  | 'invalid-attribute'
  | 'missing-attribute'
  | 'bad-link'
  | 'no-such-person'
  | 'duplicate'
  | 'missing-required'
  | 'annuity-mismatch'

export interface RoleIssue {
  code: RoleIssueCode
  /** Errors make results wrong; warnings make them less complete (missing facts). */
  severity: 'error' | 'warning'
  message: string
  /** The accounts involved (none for a missing role). */
  acctIds: string[]
  role?: RoleId
  attr?: string
  owner?: Owner
}

/** Every role problem in the household, in a stable order (account problems first, then household ones). */
export function validateRoles(
  accounts: readonly RoleAccount[],
  household: HouseholdShape = defaultHouseholdShape,
): RoleIssue[] {
  const issues: RoleIssue[] = []
  const personLabel: Record<Owner, string> = {
    person1: household.names?.person1 ?? 'Person 1',
    person2: household.names?.person2 ?? 'Person 2',
    joint: 'joint',
  }
  const byId = new Map(accounts.map((a) => [a.id, a]))
  const valid: { acct: RoleAccount; def: RoleDef }[] = []

  for (const acct of accounts) {
    if (!isRoleId(acct.role)) {
      issues.push({
        code: 'unknown-role',
        severity: 'error',
        message: `${acct.name} has a role this version doesn't know (${acct.role}).`,
        acctIds: [acct.id],
      })
      continue
    }
    const def = roleCatalog[acct.role]
    if (def.acctType !== acct.acctType) {
      issues.push({
        code: 'wrong-type',
        severity: 'error',
        message: `${acct.name} is ${article(acct.acctType)} account, but ${def.label} is for ${def.acctType.toLowerCase()} accounts.`,
        acctIds: [acct.id],
        role: def.id,
      })
      continue
    }
    valid.push({ acct, def })
    for (const p of attrProblems(def.id, acct.attrs)) {
      issues.push({
        code: 'invalid-attribute',
        severity: 'error',
        message: `${acct.name}: ${p.message}`,
        acctIds: [acct.id],
        role: def.id,
        attr: p.attr,
      })
    }
    for (const spec of def.attrs) {
      const value = acct.attrs[spec.key]
      if (value === undefined || value === null || value === '') {
        if (spec.required) {
          issues.push({
            code: 'missing-attribute',
            severity: 'warning',
            // A loan without its rate or payment isn't a plan debt until it has them (P15.3).
            message: `${acct.name} (${def.label}) has no ${spec.label.toLowerCase()}.${def.budget.loanPayment && (spec.key === 'rate' || spec.key === 'payment') ? ' The plan leaves the loan out until it’s entered.' : ''}`,
            acctIds: [acct.id],
            role: def.id,
            attr: spec.key,
          })
        }
        continue
      }
      if (spec.kind === 'owner' && value === 'person2' && household.adults === 1) {
        issues.push({
          code: 'no-such-person',
          severity: 'error',
          message: `${acct.name} belongs to Person 2, but the household has one adult.`,
          acctIds: [acct.id],
          role: def.id,
          attr: spec.key,
        })
      }
      if (spec.kind === 'link' && typeof value === 'string') {
        const target = byId.get(value)
        if (!target) {
          issues.push({
            code: 'bad-link',
            severity: 'error',
            message: `${acct.name}: its ${spec.label.toLowerCase()} account no longer exists.`,
            acctIds: [acct.id],
            role: def.id,
            attr: spec.key,
          })
        } else if (!spec.roles.includes(target.role as RoleId)) {
          const allowed = spec.roles.map((r) => roleCatalog[r].label).join(' or ')
          issues.push({
            code: 'bad-link',
            severity: 'error',
            message: `${acct.name}: its ${spec.label.toLowerCase()} is ${target.name}, which isn't ${allowed}.`,
            acctIds: [acct.id, target.id],
            role: def.id,
            attr: spec.key,
          })
        }
      }
    }
  }

  // A pending choice's options fit its account [FR-RET-12]: a pension can't keep an account, and an annuity's choice
  // is to keep its funding account or annuitize it, never a lump sum.
  for (const { acct, def } of valid) {
    const choice = acct.attrs.choice as { options?: { kind?: string }[] } | undefined
    if (!choice || !Array.isArray(choice.options)) continue
    const kinds = new Set(choice.options.map((o) => o.kind))
    const problem = (message: string) =>
      issues.push({
        code: 'invalid-attribute',
        severity: 'error',
        message: `${acct.name}: ${message}`,
        acctIds: [acct.id],
        role: def.id,
        attr: 'choice',
      })
    if (def.id === 'pension' && kinds.has('keep'))
      problem('a pension’s choice can’t keep an account. Remove the Keep the account option.')
    if (def.id === 'annuity' && kinds.has('lump-sum'))
      problem('an annuity’s choice is to keep its account or annuitize it, not a lump sum. Remove that option.')
    if (def.id === 'annuity' && typeof acct.attrs.fundedBy !== 'string')
      problem('a pending choice needs the account that pays for the annuity. Set Paid for by, or remove the choice.')
  }

  // An annuity paid for by an account [FR-RET-11]: its tax follows the link, so its own facts must agree.
  for (const { acct, def } of valid) {
    if (def.id !== 'annuity' || typeof acct.attrs.fundedBy !== 'string') continue
    const funder = byId.get(acct.attrs.fundedBy)
    if (!funder) continue
    const issue = (attr: string, message: string, severity: 'error' | 'warning' = 'error') =>
      issues.push({
        code: 'annuity-mismatch',
        severity,
        message: `${acct.name} is paid for by ${funder.name}: ${message}`,
        acctIds: [acct.id, funder.id],
        role: def.id,
        attr,
      })
    if (funder.role === 'deferred-annuity') {
      if (acct.attrs.nonQualified === false)
        issue(
          'nonQualified',
          'a deferred annuity is after-tax money. Turn on Bought with after-tax money, or clear it.',
        )
      if (acct.attrs.basis !== undefined)
        issue('basis', 'its investment in the contract comes from that account when payments start. Clear it here.')
      if (acct.attrs.exclusionRatio === undefined)
        issue(
          'exclusionRatio',
          'enter the exclusion ratio from the quote, or the whole payment is taxed until it is.',
          'warning',
        )
    } else if (funder.role !== undefined) {
      if (acct.attrs.nonQualified === true)
        issue('nonQualified', 'a traditional account’s annuity is fully taxable. Clear Bought with after-tax money.')
      if (acct.attrs.basis !== undefined || acct.attrs.exclusionRatio !== undefined)
        issue(
          acct.attrs.basis !== undefined ? 'basis' : 'exclusionRatio',
          'a traditional account’s annuity has no tax-free part. Clear the investment in the contract and exclusion ratio.',
        )
    }
  }

  // Cardinality.
  const holders = new Map<RoleId, RoleAccount[]>()
  for (const { acct, def } of valid) holders.set(def.id, [...(holders.get(def.id) ?? []), acct])
  for (const [role, accts] of holders) {
    const def = roleCatalog[role]
    if (def.cardinality === 'one' && accts.length > 1) {
      issues.push({
        code: 'duplicate',
        severity: 'error',
        message: `${def.label} is one account per household, but ${names(accts)} all have it.`,
        acctIds: accts.map((a) => a.id),
        role,
      })
    }
    if (def.cardinality === 'shared-or-per-person') {
      const shared = accts.filter((a) => a.attrs.owner !== 'person1' && a.attrs.owner !== 'person2')
      if (shared.length > 1) {
        issues.push({
          code: 'duplicate',
          severity: 'error',
          message: `${def.label} is one shared account or one per person, but ${names(shared)} are all shared.`,
          acctIds: shared.map((a) => a.id),
          role,
        })
      }
    }
    if (def.cardinality === 'per-person' || def.cardinality === 'shared-or-per-person') {
      for (const who of ['person1', 'person2'] as const) {
        const theirs = accts.filter((a) => a.attrs.owner === who)
        if (theirs.length > 1) {
          issues.push({
            code: 'duplicate',
            severity: 'error',
            message: `${def.label} is one account per person, but ${personLabel[who]} has ${names(theirs)}.`,
            acctIds: theirs.map((a) => a.id),
            role,
            owner: who,
          })
        }
      }
    }
  }

  // Required roles: Net Worth always; each earner's payroll taxes; income taxes once anyone earns.
  // A shared account (no owner, or joint) of a shared-or-per-person role covers everyone.
  const sharable = (role: RoleId) => roleCatalog[role].cardinality === 'shared-or-per-person'
  const has = (role: RoleId, who?: Owner) =>
    (holders.get(role) ?? []).some(
      (a) =>
        who === undefined ||
        a.attrs.owner === who ||
        (sharable(role) && a.attrs.owner !== 'person1' && a.attrs.owner !== 'person2'),
    )
  const missing = (role: RoleId, why: string, who?: Owner) => {
    if (has(role, who)) return
    const label = roleCatalog[role].label
    issues.push({
      code: 'missing-required',
      severity: 'error',
      message: `${who ? `${personLabel[who]} needs` : 'The household needs'} a ${label} account${why}.`,
      acctIds: [],
      role,
      ...(who ? { owner: who } : {}),
    })
  }
  missing('net-worth', '')
  const earners = (role: RoleId) =>
    new Set(
      (holders.get(role) ?? []).map((a) => a.attrs.owner).filter((o): o is Owner => o === 'person1' || o === 'person2'),
    )
  const wageEarners = earners('wages')
  const selfEmployed = earners('self-employment-income')
  for (const who of wageEarners) {
    missing('social-security-tax', ' for the tax withheld from their wages', who)
    missing('medicare-tax', ' for the tax withheld from their wages', who)
  }
  for (const who of selfEmployed) missing('self-employment-tax', ' for their self-employment income', who)
  if (wageEarners.size + selfEmployed.size > 0) {
    missing('federal-income-tax', ', since someone in it earns income')
    if (household.stateIncomeTax) missing('state-income-tax', ', since someone in it earns income')
  }
  return issues
}

function article(acctType: AcctTypeStr): string {
  const word = acctType.toLowerCase()
  return /^[aeiou]/.test(word) ? `an ${word}` : `a ${word}`
}

function names(accts: readonly RoleAccount[]): string {
  const list = accts.map((a) => a.name)
  return list.length <= 2 ? list.join(' and ') : `${list.slice(0, -1).join(', ')} and ${list.at(-1)}`
}
