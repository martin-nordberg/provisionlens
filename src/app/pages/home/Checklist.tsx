import { Link } from '@tanstack/react-router'
import { useState } from 'react'
import { usePlensFile } from '@/app/files/plensFile.ts'
import { useAccounts, useRoleProblemCount } from '@/app/ledger/ledgerData.ts'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { useDocument } from '@/state/documentStore.ts'
import { getStoreClient, useStoreQuery } from '@/state/storeClient.ts'

// The getting-started checklist on the Dashboard [FR-HLP-4, D: OQ-HLP-1, Q1, P15.11]: the setup tasks in the order of work, in
// four steps: the ledger, the budget, goals, then retirement. Each task links to the page that completes it, but only
// from the first step that isn't done: a later step waits for the ones before it, so a household doesn't skip ahead.
// It hides when everything is done or it's dismissed (per file, in this browser). No tour overlay.

const NET_WORTH = 'acctnetworth0000000000000000'

/** The order of work (Q1). */
export const CHECKLIST_STEPS = ['The ledger', 'The budget', 'Goals', 'Retirement'] as const

export interface ChecklistItem {
  id: string
  label: string
  done: boolean
  to: string
  hint: string
  /** Its step: 1 the ledger, 2 the budget, 3 goals, 4 retirement. */
  step: 1 | 2 | 3 | 4
}

/** The first step with something left to do (5 when all are done). */
export const currentStep = (items: readonly ChecklistItem[]): number =>
  Math.min(5, ...items.filter((i) => !i.done).map((i) => i.step))

/** The checklist from the file's state (pure, for tests). */
export function checklistItems(s: {
  accounts: number
  roleProblems: number
  /** Wages accounts without a paycheck template's gross pay. */
  wagesWithoutTemplate: number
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
      step: 1,
    },
    {
      id: 'balances',
      label: 'Starting balances',
      done: s.transactions > 0,
      to: '/onboarding',
      hint: 'What each account holds today',
      step: 1,
    },
    {
      id: 'import',
      label: 'A first import',
      done: s.imported > 0,
      to: '/past/import',
      hint: 'A bank or card file',
      step: 1,
    },
    {
      id: 'paychecks',
      label: 'Paycheck templates',
      done: s.wagesWithoutTemplate === 0,
      to: '/setup/paychecks',
      hint: 'What each paycheck pays and saves',
      step: 1,
    },
    {
      id: 'budget',
      label: 'A budget',
      done: s.budgets > 0,
      to: '/next-year',
      hint: 'Next year’s plan for spending',
      step: 2,
    },
    { id: 'goals', label: 'Goals', done: s.goals > 0, to: '/goals', hint: 'What you’re saving for', step: 3 },
    {
      id: 'earnings',
      label: 'Each adult’s earnings record',
      done: s.hasPlan && s.adultsWithoutRecord.length === 0,
      to: '/setup/earnings-history',
      hint: s.adultsWithoutRecord.length
        ? `Missing for ${s.adultsWithoutRecord.join(' and ')}`
        : 'From the SSA statement',
      step: 4,
    },
    {
      id: 'retirement',
      label: 'Retirement dates',
      done: s.hasPlan && s.workingWithoutRetirement.length === 0,
      to: '/setup/work',
      hint: s.workingWithoutRetirement.length
        ? `Missing for ${s.workingWithoutRetirement.join(' and ')}`
        : 'When each adult plans to stop working',
      step: 4,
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
  const roleProblems = useRoleProblemCount()
  const client = getStoreClient()
  const transactions = useStoreQuery(client, 'transactions', 'countTransactionsAll').data
  const imported = useStoreQuery(client, 'transactions', 'countImportedTransactions').data
  const budgets = useStoreQuery(client, 'budgets', 'findBudgetsAll').data
  const plan = useDocument((s) => s.file)
  const [dismissed, setDismissed] = useState(() => (file ? readDismissed(file.fileId) : false))
  if (!file || transactions === undefined || imported === undefined || !budgets) return null
  const real = accounts.filter((a) => a.id !== NET_WORTH)
  const people = plan
    ? [plan.household.people.person1, plan.household.people.person2].filter((p) => p !== undefined)
    : []
  const scenario = plan?.scenarios[0]
  const items = checklistItems({
    accounts: real.length,
    roleProblems,
    wagesWithoutTemplate: real.filter(
      (a) => a.role === 'wages' && !((a.roleAttrs.paycheck as { gross?: number } | undefined)?.gross ?? 0),
    ).length,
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
        // Pay from a paycheck template (P15.7) counts, as does pay entered in Work and pay.
        const paycheck = real.some(
          (a) => a.role === 'wages' && a.roleAttrs.paycheck && (a.roleAttrs.owner ?? 'person1') === k,
        )
        return w && ((w.salary ?? 0) > 0 || paycheck || w.businesses.length > 0) && !w.retireAt
      })
      .map((k) =>
        k === 'person1' ? plan!.household.people.person1.name : (plan!.household.people.person2?.name ?? k),
      ),
  })
  const left = items.filter((i) => !i.done)
  const current = currentStep(items)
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
      <ol className="grid gap-2 text-sm">
        {CHECKLIST_STEPS.map((title, k) => {
          const step = k + 1
          const later = step > current
          const open = items.some((i) => i.step === step && !i.done)
          return (
            <li
              key={title}
              data-testid={`step-${step}`}
              data-current={step === current}
              aria-label={`Step ${step}: ${title}`}
            >
              <p className={cn('font-medium text-xs', step === current ? 'text-brand' : 'text-muted-foreground')}>
                {step}. {title}
                {later && open && (
                  <span className="font-normal"> · after {CHECKLIST_STEPS[current - 1]?.toLowerCase()}</span>
                )}
              </p>
              <ul className="grid gap-1">
                {items
                  .filter((i) => i.step === step)
                  .map((i) => (
                    <li key={i.id} className="flex items-center gap-2" data-testid={`check-${i.id}`} data-done={i.done}>
                      <span aria-hidden className={i.done ? 'text-emerald-600' : 'text-muted-foreground'}>
                        {i.done ? '✓' : '○'}
                      </span>
                      {i.done ? (
                        <span className="text-muted-foreground line-through">{i.label}</span>
                      ) : later ? (
                        <span className="text-muted-foreground">{i.label}</span>
                      ) : (
                        <Link to={i.to} className="text-brand hover:underline">
                          {i.label}
                        </Link>
                      )}
                      {!i.done && !later && <span className="text-muted-foreground text-xs">{i.hint}</span>}
                      <span className="sr-only">{i.done ? 'done' : later ? 'later' : 'to do'}</span>
                    </li>
                  ))}
              </ul>
            </li>
          )
        })}
      </ol>
    </section>
  )
}
