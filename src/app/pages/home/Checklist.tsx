import { Link } from '@tanstack/react-router'
import { useState } from 'react'
import { usePlensFile } from '@/app/files/plensFile.ts'
import { useAccounts } from '@/app/ledger/ledgerData.ts'
import { Button } from '@/components/ui/button'
import { validateRoles } from '@/ledger/roles/validate.ts'
import { useDocument } from '@/state/documentStore.ts'
import { getStoreClient, useStoreQuery } from '@/state/storeClient.ts'

// The getting-started checklist on Home [FR-HLP-4, D: OQ-HLP-1]: the setup tasks, each linking to the page that
// completes it. It hides when everything is done or it's dismissed (per file, in this browser). No tour overlay.

const NET_WORTH = 'acctnetworth0000000000000000'

export interface ChecklistItem {
  id: string
  label: string
  done: boolean
  to: string
  hint: string
}

/** The checklist from the file's state (pure, for tests). */
export function checklistItems(s: {
  accounts: number
  roleProblems: number
  transactions: number
  imported: number
  budgets: number
  goals: number
  hasPlan: boolean
  adultsWithoutRecord: string[]
  workingWithoutRetirement: string[]
}): ChecklistItem[] {
  return [
    {
      id: 'accounts',
      label: 'Accounts with roles',
      done: s.accounts > 0 && s.roleProblems === 0,
      to: s.accounts > 0 ? '/setup/roles' : '/onboarding',
      hint: s.accounts > 0 ? `${s.roleProblems} role problem(s) to fix` : 'Create your accounts',
    },
    {
      id: 'balances',
      label: 'Starting balances',
      done: s.transactions > 0,
      to: '/onboarding',
      hint: 'What each account holds today',
    },
    { id: 'import', label: 'A first import', done: s.imported > 0, to: '/past/import', hint: 'A bank or card file' },
    { id: 'budget', label: 'A budget', done: s.budgets > 0, to: '/next-year', hint: 'Next year’s plan for spending' },
    { id: 'goals', label: 'Goals', done: s.goals > 0, to: '/goals', hint: 'What you’re saving for' },
    {
      id: 'earnings',
      label: 'Each adult’s earnings record',
      done: s.hasPlan && s.adultsWithoutRecord.length === 0,
      to: '/retiring/setup',
      hint: s.adultsWithoutRecord.length
        ? `Missing for ${s.adultsWithoutRecord.join(' and ')}`
        : 'From the SSA statement',
    },
    {
      id: 'retirement',
      label: 'Retirement dates',
      done: s.hasPlan && s.workingWithoutRetirement.length === 0,
      to: '/building/setup',
      hint: s.workingWithoutRetirement.length
        ? `Missing for ${s.workingWithoutRetirement.join(' and ')}`
        : 'When each adult plans to stop working',
    },
  ]
}

const dismissKey = (fileId: string) => `plens-checklist-dismissed:${fileId}`
const readDismissed = (fileId: string) => {
  try {
    return localStorage.getItem(dismissKey(fileId)) === '1'
  } catch {
    return false
  }
}

export function Checklist() {
  const file = usePlensFile((s) => s.file)
  const accounts = useAccounts()
  const client = getStoreClient()
  const transactions = useStoreQuery(client, 'transactions', 'countTransactionsAll').data
  const imported = useStoreQuery(client, 'transactions', 'countImportedTransactions').data
  const budgets = useStoreQuery(client, 'budgets', 'findBudgetsAll').data
  const plan = useDocument((s) => (s.source === 'plens' ? s.file : null))
  const [dismissed, setDismissed] = useState(() => (file ? readDismissed(file.fileId) : false))
  if (!file || transactions === undefined || imported === undefined || !budgets) return null
  const real = accounts.filter((a) => a.id !== NET_WORTH)
  const roleProblems = validateRoles(
    accounts.map((a) => ({
      id: a.id as string,
      name: a.name as string,
      acctType: a.acctType,
      role: a.role as string,
      attrs: (a.roleAttrs ?? {}) as never,
    })),
    { adults: plan?.household.people.person2 ? 2 : 1, stateIncomeTax: (plan?.household.state ?? 'SC') === 'SC' },
  ).length
  const people = plan
    ? [plan.household.people.person1, plan.household.people.person2].filter((p) => p !== undefined)
    : []
  const scenario = plan?.scenarios[0]
  const items = checklistItems({
    accounts: real.length,
    roleProblems,
    transactions,
    imported,
    budgets: budgets.length,
    goals: scenario?.goals.length ?? 0,
    hasPlan: plan !== null,
    adultsWithoutRecord: people
      .filter((p) => p.ss.status === 'not_claiming' && p.earningsRecord.length === 0)
      .map((p) => p.name),
    workingWithoutRetirement: (['person1', 'person2'] as const)
      .filter((k) => {
        const w = scenario?.work[k]
        return w && (w.salary > 0 || w.businesses.length > 0) && !w.retireAt
      })
      .map((k) =>
        k === 'person1' ? plan!.household.people.person1.name : (plan!.household.people.person2?.name ?? k),
      ),
  })
  const left = items.filter((i) => !i.done)
  if (dismissed || left.length === 0) return null
  return (
    <section
      aria-label="Getting started"
      className="grid max-w-3xl gap-2 rounded-lg border p-3"
      data-testid="checklist"
    >
      <header className="flex items-center gap-2">
        <h3 className="font-semibold text-sm">Getting started</h3>
        <span className="text-muted-foreground text-xs">
          {items.length - left.length} of {items.length} done
        </span>
        <Button
          variant="ghost"
          size="sm"
          className="ml-auto h-6 text-xs"
          onClick={() => {
            try {
              localStorage.setItem(dismissKey(file.fileId), '1')
            } catch {
              // Private windows may refuse storage; it then shows again next time.
            }
            setDismissed(true)
          }}
        >
          Dismiss
        </Button>
      </header>
      <ul className="grid gap-1 text-sm">
        {items.map((i) => (
          <li key={i.id} className="flex items-center gap-2" data-testid={`check-${i.id}`} data-done={i.done}>
            <span aria-hidden className={i.done ? 'text-emerald-600' : 'text-muted-foreground'}>
              {i.done ? '✓' : '○'}
            </span>
            {i.done ? (
              <span className="text-muted-foreground line-through">{i.label}</span>
            ) : (
              <Link to={i.to} className="text-brand hover:underline">
                {i.label}
              </Link>
            )}
            {!i.done && <span className="text-muted-foreground text-xs">{i.hint}</span>}
            <span className="sr-only">{i.done ? 'done' : 'to do'}</span>
          </li>
        ))}
      </ul>
    </section>
  )
}
