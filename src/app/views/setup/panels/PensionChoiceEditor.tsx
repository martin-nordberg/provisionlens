import { Link } from '@tanstack/react-router'
import { Field, FieldRow, SelectField } from '@/app/components/fields.tsx'
import { runCommand, useAccounts } from '@/app/ledger/ledgerData.ts'
import { TIPS } from '@/app/tips.ts'
import { Button } from '@/components/ui/button'
import { centsToDollars, dollarsToCents } from '@/engine/money/index.ts'
import { optionName, type PensionChoice, type PensionOption, pensionChoiceSchema } from '@/ledger/pensions/choice.ts'

// A pension's pending choice on Setup › Other income [P15.12, Q23]: the options (a lump sum, single life, joint and
// survivor) with their amounts and dates, kept on the pension's account. The Console compares them and recommends one.
// An annuity paid for by an account [P17.4, FR-RET-12] has the same editor: keep the account, or annuitize it on a
// quote (its monthly payment, first payment, survivor share and the premium the quote is for).

type Attrs = Record<string, unknown>

const ymOf = (d: string) => d.slice(0, 7)
const dateOf = (ym: string) => `${ym}-01`
const startOf = (o: PensionOption | undefined, fallback: string) =>
  o === undefined || o.kind === 'keep' ? fallback : o.kind === 'lump-sum' ? o.date : o.startDate

export function PensionChoiceEditor({
  acctId,
  name,
  baseYear,
  annuity = false,
}: {
  acctId: string
  name: string
  baseYear: number
  /** A linked annuity's choice: keep the account or annuitize it (no lump sum). */
  annuity?: boolean
}) {
  const accounts = useAccounts()
  const acct = accounts.find((a) => a.id === acctId)
  if (!acct) return null
  const attrs = (acct.roleAttrs ?? {}) as Attrs
  const parsed = pensionChoiceSchema.safeParse(attrs.choice)
  const choice: PensionChoice | null = parsed.success ? parsed.data : null
  const write = (next: PensionChoice | null) => {
    const { choice: _drop, ...rest } = attrs
    void runCommand('accounts', 'patchAccount', {
      id: acctId,
      roleAttrs: (next ? { ...rest, choice: next } : rest) as never,
    })
  }

  if (!choice) {
    // Start from the account's payout, if it has one, as the single-life option, with joint and 50% survivor beside it.
    const monthly = typeof attrs.monthly === 'number' ? attrs.monthly : 200_000
    const startDate = typeof attrs.startDate === 'string' ? attrs.startDate : `${baseYear + 1}-01-01`
    return (
      <div className="flex items-center gap-2 text-xs">
        <span className="text-muted-foreground">
          {annuity
            ? 'Still deciding whether to annuitize the account, or on which quote?'
            : 'A choice still to make, such as a lump sum or joint and survivor?'}
        </span>
        <Button
          variant="outline"
          size="sm"
          className="h-6 px-1.5 text-xs"
          onClick={() =>
            write({
              options: annuity
                ? [{ kind: 'keep' }, { kind: 'annuity', monthly, startDate, survivorPercent: 0 }]
                : [
                    { kind: 'annuity', monthly, startDate, survivorPercent: 0 },
                    { kind: 'annuity', monthly: Math.round(monthly * 0.9), startDate, survivorPercent: 0.5 },
                  ],
            })
          }
        >
          Add a pending choice
        </Button>
      </div>
    )
  }

  const setOption = (i: number, o: PensionOption) =>
    write({ ...choice, options: choice.options.map((x, j) => (j === i ? o : x)) })
  const chosen = choice.chosen
  return (
    <div className="grid gap-2 rounded-md border border-dashed p-2" data-testid="pension-choice">
      <p className="text-xs">
        <strong>{name}: a pending choice.</strong>{' '}
        {chosen !== undefined ? (
          choice.options[chosen]!.kind === 'keep' ? (
            <>Keep the account chosen: it stays invested, and the plan has no annuity.</>
          ) : (
            <>{optionName(choice.options[chosen]!)} chosen: the plan rolls it into a traditional IRA when it’s paid.</>
          )
        ) : (
          <>
            The plan assumes the first option until one is chosen; the{' '}
            <Link to="/retiring/console" className="text-brand underline underline-offset-2">
              Retiring Years Console
            </Link>{' '}
            compares them and recommends one.
          </>
        )}
      </p>
      {choice.options.map((o, i) => {
        const label = `${name}, option ${i + 1}`
        return (
          // biome-ignore lint/suspicious/noArrayIndexKey: options have no ids; their position is the option's identity
          <FieldRow key={`${i}-${o.kind}`}>
            <SelectField
              label={`${label}: kind`}
              tip={TIPS[annuity ? 'annuityChoice.kind' : 'pensionChoice.kind']}
              value={o.kind}
              options={
                annuity
                  ? [
                      { value: 'annuity' as const, label: 'Annuitize on a quote' },
                      { value: 'keep' as const, label: 'Keep the account' },
                    ]
                  : [
                      { value: 'annuity' as const, label: 'Monthly annuity' },
                      { value: 'lump-sum' as const, label: 'Lump sum' },
                    ]
              }
              onChange={(v) => {
                if (v === o.kind) return
                const date = startOf(o, `${baseYear + 1}-01-01`)
                setOption(
                  i,
                  v === 'keep'
                    ? { kind: 'keep' }
                    : v === 'lump-sum'
                      ? { kind: 'lump-sum', amount: o.kind === 'annuity' ? o.monthly * 150 : 1, date }
                      : { kind: 'annuity', monthly: 200_000, startDate: date, survivorPercent: 0 },
                )
              }}
            />
            {o.kind === 'keep' ? (
              <span className="self-end text-muted-foreground text-xs">
                The account stays invested, drawn as needed.
              </span>
            ) : o.kind === 'lump-sum' ? (
              <>
                <Field
                  label={`${label}: amount`}
                  tip={TIPS['pensionChoice.amount']}
                  type="currency"
                  min={1}
                  value={centsToDollars(o.amount)}
                  onCommit={(v) => setOption(i, { ...o, amount: Math.max(1, dollarsToCents(v as number)) })}
                />
                <Field
                  label={`${label}: paid`}
                  tip={TIPS['pensionChoice.date']}
                  type="yearMonth"
                  value={ymOf(o.date)}
                  onCommit={(v) => typeof v === 'string' && setOption(i, { ...o, date: dateOf(v) })}
                />
              </>
            ) : (
              <>
                <Field
                  label={`${label}: monthly`}
                  tip={TIPS['pensionChoice.monthly']}
                  type="currency"
                  min={1}
                  value={centsToDollars(o.monthly)}
                  onCommit={(v) => setOption(i, { ...o, monthly: Math.max(1, dollarsToCents(v as number)) })}
                />
                <Field
                  label={`${label}: first payment`}
                  tip={TIPS['pensionChoice.date']}
                  type="yearMonth"
                  value={ymOf(o.startDate)}
                  onCommit={(v) => typeof v === 'string' && setOption(i, { ...o, startDate: dateOf(v) })}
                />
                <Field
                  label={`${label}: survivor share`}
                  tip={TIPS['pensionChoice.survivor']}
                  type="percent"
                  min={0}
                  max={1}
                  value={o.survivorPercent}
                  onCommit={(v) => setOption(i, { ...o, survivorPercent: v as number })}
                />
                {annuity && (
                  <Field
                    label={`${label}: quote’s premium`}
                    tip={TIPS['annuities.quotePremium']}
                    type="currency"
                    optional
                    min={1}
                    value={o.quotePremium === undefined ? undefined : centsToDollars(o.quotePremium)}
                    onCommit={(v) => {
                      const { quotePremium: _q, ...rest } = o
                      setOption(
                        i,
                        typeof v === 'number' ? { ...rest, quotePremium: Math.max(1, dollarsToCents(v)) } : rest,
                      )
                    }}
                  />
                )}
              </>
            )}
            <Button
              variant="ghost"
              size="sm"
              className="h-6 self-end px-1.5 text-xs"
              disabled={choice.options.length <= 2}
              aria-label={`Remove ${label}`}
              onClick={() => {
                const options = choice.options.filter((_, j) => j !== i)
                const { chosen: c, ...rest } = choice
                write({ ...rest, options, ...(c !== undefined && c !== i ? { chosen: c > i ? c - 1 : c } : {}) })
              }}
            >
              Remove
            </Button>
          </FieldRow>
        )
      })}
      <div className="flex gap-2">
        <Button
          variant="outline"
          size="sm"
          className="h-6 px-1.5 text-xs"
          disabled={choice.options.length >= 8}
          onClick={() => {
            const date = startOf(
              choice.options.find((o) => o.kind !== 'keep'),
              `${baseYear + 1}-01-01`,
            )
            const added: PensionOption = annuity
              ? { kind: 'annuity', monthly: 200_000, startDate: date, survivorPercent: 0.5 }
              : { kind: 'lump-sum', amount: 25_000_000, date }
            write({ ...choice, options: [...choice.options, added] })
          }}
        >
          Add an option
        </Button>
        <Button variant="ghost" size="sm" className="h-6 px-1.5 text-xs" onClick={() => write(null)}>
          Remove the choice
        </Button>
      </div>
    </div>
  )
}
