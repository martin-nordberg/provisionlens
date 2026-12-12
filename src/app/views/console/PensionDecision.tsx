import { toast } from 'sonner'
import { runCommand, useAccounts } from '@/app/ledger/ledgerData.ts'
import { Button } from '@/components/ui/button'
import { formatYM, parseYM, type YM } from '@/engine/core/dates.ts'
import type { Prepared } from '@/engine/model/prepare.ts'
import { describeClaim } from '@/engine/recommend/claims.ts'
import { explainOption, optionLabel } from '@/engine/recommend/pension.ts'
import { attrsChoosing } from '@/ledger/pensions/choice.ts'
import { cn } from '@/lib/utils'
import type { PensionChoiceT, PensionOptionT } from '@/schema/model.ts'
import type { PensionComparison } from '@/state/consoleStore.ts'
import { money } from './KpiTiles.tsx'

// The pension decision on the Retiring Years Console [P15.12, Q23, FR-RET-7]: each option of a pension's pending
// choice, run at the recommended claiming date on the same paths, with the recommendation, Explain's reasons, and a
// button that writes the choice to the pension's account.

const pct = (x: number) => `${Math.round(x * 100)}%`
const monthYear = (m: YM) =>
  new Date(`${formatYM(m)}-15T00:00:00Z`).toLocaleDateString('en-US', {
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  })

function amounts(o: PensionOptionT): string {
  if (o.kind === 'keep') return 'Stays invested, drawn as needed'
  return o.kind === 'lump-sum'
    ? `${money(o.amount)} in ${monthYear(parseYM(o.date))}, into an IRA`
    : `${money(o.monthly)} a month from ${monthYear(parseYM(o.start))}` +
        (o.quotePremium !== undefined ? ` (quote for ${money(o.quotePremium)})` : '')
}

/** "keep the account" or "take single life", for the recommendation's heading and the toast. */
const verb = (o: PensionOptionT) => (o.kind === 'keep' ? 'keep the account' : `take ${optionLabel(o).toLowerCase()}`)

/**
 * What annuitizing would use [FR-RET-12]: the amount used, or the funding account's balance at the base date.
 */
function amountUsed(prep: Prepared, c: PensionChoiceT): number | undefined {
  if (c.fundedBy === undefined) return undefined
  if (c.amountUsed !== undefined) return c.amountUsed
  const i = prep.scenario.accounts.findIndex((a) => a.ledgerAcctId === c.fundedBy || a.id === c.fundedBy)
  return prep.accounts[i]?.balance
}

export function PensionDecisions({ prep, pensions }: { prep: Prepared; pensions: PensionComparison[] }) {
  return (
    <>
      {pensions.map((p) => {
        // A result from before a choice was made can point at a choice that has moved: show it only if it still fits.
        const c = prep.scenario.income.choices[p.index]
        const fits = c && p.rec && !c.decided && c.label === p.label && c.options.length === p.rec.metrics.length
        return fits ? <PensionDecision key={p.index} prep={prep} choice={c} comparison={p} /> : null
      })}
    </>
  )
}

function PensionDecision({
  prep,
  choice: c,
  comparison: p,
}: {
  prep: Prepared
  choice: PensionChoiceT
  comparison: PensionComparison
}) {
  const accounts = useAccounts()
  const rec = p.rec!
  const owner = prep.people[c.owner === 'person2' ? 1 : 0]
  const birth = parseYM(owner.birthDate.slice(0, 7))
  const lines = explainOption(rec, c, {
    name: optionLabel,
    money,
    when: (m) => `${monthYear(m)} (age ${Math.floor((m - birth) / 12)})`,
    until: birth + 100 * 12,
    owner: owner.name,
    ...(amountUsed(prep, c) !== undefined ? { amountUsed: amountUsed(prep, c)! } : {}),
  })
  const choose = (i: number) => {
    const acct = accounts.find((a) => a.id === c.ledgerAcctId)
    if (!acct) return
    void runCommand('accounts', 'patchAccount', {
      id: acct.id,
      roleAttrs: attrsChoosing((acct.roleAttrs ?? {}) as Record<string, unknown>, i) as never,
    }).then((ok) => ok && toast.success(`${c.label}: ${optionLabel(c.options[i]!).toLowerCase()} chosen`))
  }
  const kind = c.fundedBy !== undefined ? 'Annuity decision' : 'Pension decision'
  return (
    <section
      aria-label={`${kind}: ${c.label}`}
      className="grid gap-2 rounded-lg border p-3"
      data-testid="pension-decision"
    >
      <div className="flex flex-wrap items-baseline gap-x-3">
        <h2 className="font-semibold text-base" data-testid="pension-recommendation">
          {c.label}: {verb(c.options[rec.best]!)}
        </h2>
        <span className="text-muted-foreground text-xs">
          each option claiming at {describeClaim(prep, p.claim)}
          {!rec.floorsMet && ' — no option meets the success floor'}
        </span>
      </div>
      <table className="w-full text-xs">
        <thead className="text-left text-muted-foreground">
          <tr>
            <th className="font-normal">Option</th>
            <th className="font-normal">Pays</th>
            <th className="text-right font-normal">Success</th>
            <th className="text-right font-normal">Median terminal wealth</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {c.options.map((o, i) => {
            const m = rec.metrics[i]!
            const best = i === rec.best
            return (
              // biome-ignore lint/suspicious/noArrayIndexKey: options have no ids; their position is the option's identity
              <tr key={`${o.kind}-${i}`} className={cn(best && 'font-semibold')} data-option={i} data-best={best}>
                <td>
                  {optionLabel(o)}
                  {best && <span className="ml-1 font-normal text-brand">recommended</span>}
                </td>
                <td>{amounts(o)}</td>
                <td className="text-right tabular-nums">{pct(m.successProb)}</td>
                <td className="text-right tabular-nums">{money(m.terminal.p50)}</td>
                <td className="text-right">
                  {c.ledgerAcctId && (
                    <Button
                      variant="outline"
                      size="sm"
                      className="h-6 px-1.5 text-xs"
                      onClick={() => choose(i)}
                      aria-label={`Choose ${optionLabel(o).toLowerCase()} for ${c.label}`}
                    >
                      Choose
                    </Button>
                  )}
                </td>
              </tr>
            )
          })}
        </tbody>
      </table>
      <ul className="grid gap-0.5 text-xs" data-testid="pension-explanation">
        {lines.map((l) => (
          <li key={l}>{l}</li>
        ))}
      </ul>
    </section>
  )
}
