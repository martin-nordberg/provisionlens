import { monthlyByAccount } from '@/engine/budget/actuals.ts'
import { budgetTemplates, fromActuals, fromForecast, fromTemplate, rollForward } from '@/engine/budget/start.ts'
import type { Account } from '@/ledger/accounts/Account.ts'
import { genBdgtId } from '@/ledger/budget/BdgtId.ts'
import { genBdlnId } from '@/ledger/budget/BdlnId.ts'
import type { BudgetLine } from '@/ledger/budget/BudgetLine.ts'
import type { LedgerCommand } from '@/ledger/compensation.ts'
import { type RoleId, roleCatalog } from '@/ledger/roles/catalog.ts'
import { getStoreClient } from '@/state/storeClient.ts'

// Starting a budget from the app [FR-BUD-12]: the starting point's lines, created with the budget as one unit (all or
// nothing, one undo step).

export type StartFrom =
  | { kind: 'blank' }
  | { kind: 'roll'; lines: readonly BudgetLine[]; fromYear: number; inflation: number }
  | {
      kind: 'forecast'
      lines: readonly BudgetLine[]
      budgeted: ReadonlyMap<string, number>
      forecast: ReadonlyMap<string, number>
      fromYear: number
      inflation: number
    }
  | { kind: 'actuals'; mode: 'average' | 'same-month' }
  | { kind: 'template'; templateId: string }

/** The twelve complete months before `today`, as posted-date ranges, each with its calendar month (0–11). */
export function trailingMonths(today: string): { start: string; end: string; month: number }[] {
  let y = Number(today.slice(0, 4))
  let m = Number(today.slice(5, 7)) - 1 // last complete month, 1-based; 0 means December of the year before
  const out: { start: string; end: string; month: number }[] = []
  for (let k = 0; k < 12; k++) {
    if (m === 0) {
      m = 12
      y--
    }
    const last = new Date(Date.UTC(y, m, 0)).getUTCDate()
    const mm = String(m).padStart(2, '0')
    out.unshift({ start: `${y}-${mm}-01`, end: `${y}-${mm}-${last}`, month: m - 1 })
    m--
  }
  return out
}

/** The commands that create the budget and its starting lines, and the roles a template needed but didn't find. */
export async function startCommands(
  year: number,
  from: StartFrom,
  accounts: readonly Account[],
  today: string,
): Promise<{ commands: LedgerCommand[]; missing: string[] }> {
  const bdgtId = genBdgtId()
  let bodies: { acctId?: string; acctCtgId?: string; vndrId?: string; description: string; pattern: unknown }[] = []
  let missing: string[] = []
  if (from.kind === 'roll') {
    bodies = rollForward(from.lines, from.fromYear, year, from.inflation)
  } else if (from.kind === 'forecast') {
    bodies = fromForecast(
      from.lines.map((l) => ({ ...l, id: l.id as string })),
      from.budgeted,
      from.forecast,
      from.fromYear,
      from.inflation,
    )
  } else if (from.kind === 'actuals') {
    const months = trailingMonths(today)
    const totals = await getStoreClient().query('reports', 'rangeTotals', months)
    const byCalendarMonth = totals.map((t) => ({ ...t, col: months[t.col]!.month }))
    const actuals = monthlyByAccount(byCalendarMonth, new Map(accounts.map((a) => [a.id as string, a.acctType])))
    bodies = fromActuals(actuals, accounts, from.mode, year)
  } else if (from.kind === 'template') {
    const template = budgetTemplates.find((t) => t.id === from.templateId)!
    const r = fromTemplate(template, accounts, year)
    bodies = r.lines
    missing = r.missing.map((role) => roleCatalog[role as RoleId].label)
  }
  const commands: LedgerCommand[] = [
    { entity: 'budgets', method: 'createBudget', input: { id: bdgtId, year } },
    ...bodies.map(
      (b): LedgerCommand => ({
        entity: 'budgetLines',
        method: 'createBudgetLine',
        input: {
          id: genBdlnId(),
          bdgtId,
          ...(b.acctId ? { acctId: b.acctId } : {}),
          ...(b.acctCtgId ? { acctCtgId: b.acctCtgId } : {}),
          ...(b.vndrId ? { vndrId: b.vndrId } : {}),
          description: b.description,
          pattern: b.pattern,
        },
      }),
    ),
  ]
  return { commands, missing }
}
