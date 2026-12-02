import { Field, FieldRow, Panel } from '@/app/components/fields.tsx'
import { DataGrid, type GridColumn } from '@/app/components/grid/DataGrid.tsx'
import { formatCurrency, formatPercent } from '@/app/components/grid/parse.ts'
import { TIPS } from '@/app/tips.ts'
import { ymYear } from '@/engine/core/dates.ts'
import { employeeSsTaxPaid } from '@/engine/ss/taxesPaid.ts'
import { updateFile, useFile, usePrepared } from '@/state/scenario.ts'
import { personName, presentPeople, type Who } from '../people.ts'

type RecordRow = { year: number; amount: number }

const recordColumns: GridColumn<RecordRow>[] = [
  {
    id: 'year',
    header: 'Year',
    tip: TIPS['earningsRecord.year'],
    type: 'integer',
    width: 70,
    min: 1937,
    max: 2100,
    get: (r) => r.year,
    set: (r, v) => ({ ...r, year: v as number }),
  },
  {
    id: 'amount',
    header: 'Taxed SS earnings',
    tip: TIPS['earningsRecord.amount'],
    type: 'currency',
    width: 140,
    min: 0,
    get: (r) => r.amount,
    set: (r, v) => ({ ...r, amount: v as number }),
  },
]

/**
 * Earnings history [FR-SS-2, FR-HH-2]: the earnings record and SSA statement estimate of each adult not yet claiming,
 * and the actual MAGI of the two years before the model starts (the IRMAA lookback).
 */
export function EarningsHistoryPanel() {
  const file = useFile()
  const prep = usePrepared()
  if (!file) return null
  const nextYear = (rows: { year: number }[], fallback: number) =>
    rows.length ? Math.max(...rows.map((r) => r.year)) + 1 : fallback
  const baseYear = Number(file.household.baseDate.slice(0, 4))
  const people = presentPeople(file)
  const recordFor = (who: Who, index: 0 | 1) => {
    const p = file.household.people[who]!
    if (p.ss.status !== 'not_claiming') return null
    const ss = p.ss
    const engine = prep?.people[index]
    const pia = engine?.ss.kind === 'not_claiming' ? engine.ss.pia : null
    const check = prep && (prep.claimant ?? 0) === index ? prep.statementCheck : null
    const name = personName(file, who)
    return (
      <div key={who} className="grid content-start gap-2">
        <h3 className="font-medium text-xs">Earnings record — {name}</h3>
        <FieldRow>
          <Field
            label="SSA statement FRA estimate (monthly)"
            tip={TIPS['ss.fraEstimateMonthly']}
            type="currency"
            optional
            value={ss.fraEstimateMonthly}
            onCommit={(v) =>
              updateFile((f) => {
                const x = f.household.people[who]!.ss
                if (x.status === 'not_claiming') x.fraEstimateMonthly = v as number | undefined
              })
            }
          />
          <Field
            label="Statement date (month)"
            tip={TIPS['ss.estimateAsOf']}
            type="yearMonth"
            optional
            value={ss.estimateAsOf}
            onCommit={(v) =>
              updateFile((f) => {
                const x = f.household.people[who]!.ss
                if (x.status === 'not_claiming') x.estimateAsOf = v as string | undefined
              })
            }
          />
        </FieldRow>
        {prep && pia && (
          <div className="rounded-md border bg-muted/40 p-2 text-xs" data-testid={`pia-summary-${who}`}>
            <div>
              Computed PIA (before COLAs, eligibility year {pia.eligibilityYear}):{' '}
              <strong>{formatCurrency(pia.basePia(ymYear(prep.baseYM) - 1))}</strong> — AIME{' '}
              {formatCurrency(pia.aime(ymYear(prep.baseYM) - 1))}
            </div>
            {check && (
              <div className={check.warn ? 'text-destructive' : 'text-muted-foreground'}>
                Statement cross-check: computed {formatCurrency(check.computed)} vs statement{' '}
                {formatCurrency(check.statement)} ({check.diffPct >= 0 ? '+' : ''}
                {formatPercent(check.diffPct, 1)})
                {check.warn ? ' — more than 2% apart; check the earnings record.' : ''}
              </div>
            )}
          </div>
        )}
        <DataGrid
          label={`Earnings record ${name}`}
          rows={p.earningsRecord}
          columns={recordColumns}
          maxHeight={360}
          newRow={() => ({ year: nextYear(p.earningsRecord, baseYear - 1), amount: 0 })}
          onChange={(rows) =>
            updateFile((f) => {
              f.household.people[who]!.earningsRecord = rows
            })
          }
        />
        <div className="text-muted-foreground text-xs" data-testid={`ss-tax-paid-${who}`}>
          Social Security tax paid (employee share):{' '}
          <strong className="text-foreground tabular-nums">
            {formatCurrency(employeeSsTaxPaid(p.earningsRecord))}
          </strong>
        </div>
      </div>
    )
  }
  const h = file.household
  return (
    <Panel
      title="Earnings history"
      description="For each adult not yet claiming, paste the earnings table from their my Social Security statement (Year and Taxed Social Security Earnings columns)."
    >
      <div className="grid gap-4 md:grid-cols-2">{people.map((who, i) => recordFor(who, i as 0 | 1))}</div>
      <h3 className="font-medium text-xs">IRMAA lookback (actual MAGI before the model starts)</h3>
      <FieldRow>
        {[0, 1].map((k) => {
          const year = String(Number(h.baseDate.slice(0, 4)) - 2 + k)
          return (
            <Field
              key={year}
              label={`${year} MAGI`}
              tip={TIPS['household.priorMagi']}
              type="currency"
              optional
              value={h.priorMagi[year]}
              onCommit={(v) =>
                updateFile((f) => {
                  if (v === undefined) delete f.household.priorMagi[year]
                  else f.household.priorMagi[year] = v as number
                })
              }
            />
          )
        })}
      </FieldRow>
    </Panel>
  )
}
