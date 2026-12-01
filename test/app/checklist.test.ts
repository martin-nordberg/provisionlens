import { expect, test } from 'bun:test'
import { checklistItems } from '@/app/pages/home/Checklist.tsx'

// P10.4 [FR-HLP-4]: the getting-started checklist tracks each setup task from the file's state.

const empty = {
  accounts: 0,
  roleProblems: 0,
  transactions: 0,
  imported: 0,
  budgets: 0,
  goals: 0,
  hasPlan: false,
  adultsWithoutRecord: [],
  workingWithoutRetirement: [],
}

test('a new file has every task to do, each linking to its page', () => {
  const items = checklistItems(empty)
  expect(items.map((i) => i.id)).toEqual([
    'accounts',
    'balances',
    'import',
    'budget',
    'goals',
    'earnings',
    'retirement',
  ])
  expect(items.every((i) => !i.done)).toBe(true)
  expect(items.find((i) => i.id === 'accounts')!.to).toBe('/onboarding')
})

test('tasks are done as the file fills in; role problems and missing records keep theirs open', () => {
  const full = {
    accounts: 20,
    roleProblems: 0,
    transactions: 500,
    imported: 40,
    budgets: 2,
    goals: 3,
    hasPlan: true,
    adultsWithoutRecord: [],
    workingWithoutRetirement: [],
  }
  expect(checklistItems(full).every((i) => i.done)).toBe(true)
  const gaps = checklistItems({ ...full, roleProblems: 2, adultsWithoutRecord: ['Casey'] })
  expect(gaps.filter((i) => !i.done).map((i) => i.id)).toEqual(['accounts', 'earnings'])
  expect(gaps.find((i) => i.id === 'earnings')!.hint).toBe('Missing for Casey')
})
