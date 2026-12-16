import { useMemo, useState } from 'react'
import { toast } from 'sonner'
import { TipLabel } from '@/app/components/TipLabel.tsx'
import { HEAD, HEAD_ROW, ROW, TABLE, tdClass, thClass } from '@/app/components/table/tableStyles.ts'
import { usePlensFile } from '@/app/files/plensFile.ts'
import { useAccounts, useEditable, useVendors } from '@/app/ledger/ledgerData.ts'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Input } from '@/components/ui/input'
import type { Account } from '@/ledger/accounts/Account.ts'
import { acctIdKey } from '@/ledger/accounts/AcctId.ts'
import { isoDateSchema } from '@/ledger/core/IsoDate.ts'
import { type Categorized, categorize, vendorHistory } from '@/ledger/import/categorize.ts'
import { applyMapping, type CsvMapping, csvMappingSchema, previewCsv } from '@/ledger/import/csv/mapping.ts'
import {
  dateMove,
  type ExistingLine,
  existingLine,
  findDuplicates,
  type ImportRow,
  importTransaction,
  type RowPlan,
} from '@/ledger/import/importRows.ts'
import { isOfx, parseOfx } from '@/ledger/import/ofx/parseOfx.ts'
import { matchesNetPay, type Paycheck } from '@/ledger/paychecks/paycheck.ts'
import { roleCatalog } from '@/ledger/roles/catalog.ts'
import type { Transaction } from '@/ledger/transactions/Transaction.ts'
import { genTxnId } from '@/ledger/transactions/TxnId.ts'
import { formatCents, formatDate } from '@/lib/format.ts'
import { cn } from '@/lib/utils'
import { runLedgerBatch } from '@/state/ledgerUndo.ts'
import { useSettings } from '@/state/settingsStore.ts'
import { getStoreClient, useStoreQuery } from '@/state/storeClient.ts'
import { NoPlensFile } from '../../home/NoPlensFile.tsx'
import { PageHeader } from '../../PageHeader.tsx'

// Past › Import [FR-IMP-1, FR-IMP-2, FR-IMP-4, FR-IMP-5, D: OQ-IMP-1, D: OQ-IMP-4]: a bank or card CSV into one
// account, through a saved column mapping per institution, or an OFX or QFX file, whose bank ids catch re-imports.
// Every line is checked first; one bad line fails the file, naming each bad line. Possible duplicates of transactions
// already in the account are shown and skipped unless the user says otherwise; a skipped one entered on another date
// moves to the bank's date (a check written before it cleared) unless the user keeps theirs, in the same undo step as
// the import. A deposit matching a paycheck template's net pay is offered as that paycheck.
// The rest are categorized by the vendors' import rules, their default accounts and past use [FR-IMP-3]; what's
// guessed or unknown is flagged for review, and unknown ones go to the chosen fallback accounts.

export function ImportPage() {
  const file = usePlensFile((s) => s.file)
  return (
    <div className="flex h-full flex-col overflow-auto p-4">
      <PageHeader title="Import" description="Bank and card files into an account." />
      {file ? <Importer /> : <NoPlensFile />}
    </div>
  )
}

const selectClass = 'h-8 min-w-0 rounded-md border bg-background px-2 text-sm'

const newMapping = (): CsvMapping => ({
  name: '',
  delimiter: ',',
  headerRows: 1,
  date: 0,
  description: 1,
  amount: { kind: 'single', column: 2, deposits: 'positive' },
  dateFormat: 'mdy',
})

function accountOption(a: Account) {
  return (
    <option key={a.id} value={a.id}>
      {a.name}
      {roleCatalog[a.role].generic ? '' : ` (${roleCatalog[a.role].label})`}
    </option>
  )
}

function Importer() {
  const accounts = useAccounts()
  const editable = useEditable()
  const settings = useSettings()
  const targets = accounts.filter((a) => a.acctType === 'ASSET' || a.acctType === 'LIABILITY')
  const [acctId, setAcctId] = useState('')
  const [fileName, setFileName] = useState('')
  const [text, setText] = useState('')
  const [mappingName, setMappingName] = useState('')
  const [draft, setDraft] = useState<CsvMapping>(newMapping())
  const [overrides, setOverrides] = useState<
    Record<number, Partial<{ counter: string; include: boolean; paycheck: boolean; keepDate: boolean }>>
  >({})
  const [moneyOut, setMoneyOut] = useState(accounts.find((a) => a.role === 'other-expense')?.id ?? '')
  const [moneyIn, setMoneyIn] = useState(accounts.find((a) => a.role === 'other-income')?.id ?? '')

  const saved = settings.csvMappings.find((m) => m.name === mappingName)
  const mapping = saved ?? draft
  const ofx = text !== '' && isOfx(text)
  const result = useMemo(
    () => (text ? (isOfx(text) ? parseOfx(text) : applyMapping(text, mapping)) : null),
    [text, mapping],
  )
  const preview = useMemo(() => (text ? previewCsv(text, mapping.delimiter) : []), [text, mapping.delimiter])

  const txns = useStoreQuery(getStoreClient(), 'transactions', 'findTransactionsByAccount', acctIdKey(acctId || 'none'))
    .data as Transaction[] | undefined
  const existing = useMemo(() => (txns ?? []).map((t) => existingLine(t, acctId)), [txns, acctId])
  const vendors = useVendors()
  const allTxns = useStoreQuery(
    getStoreClient(),
    'transactions',
    'findTransactionsForPeriod',
    isoDateSchema.parse('2000-01-01'),
    isoDateSchema.parse('2099-12-31'),
  ).data as Transaction[] | undefined
  const history = useMemo(() => vendorHistory(allTxns ?? [], acctId), [allTxns, acctId])
  const rows = result?.ok ? result.rows : []
  const categories = useMemo(
    () => new Map(rows.map((r) => [r.line, categorize(r.description, { vendors, history, importAcctId: acctId })])),
    [rows, vendors, history, acctId],
  )
  const duplicates = useMemo(() => findDuplicates(rows, existing), [rows, existing])
  const paychecks = accounts
    .filter((a) => a.role === 'wages' && a.roleAttrs.paycheck)
    .map((a) => ({ wages: a, paycheck: a.roleAttrs.paycheck as Paycheck }))
    .filter((p) => p.paycheck.deposit === acctId)

  const planFor = (row: ImportRow): RowPlan & { duplicate?: ExistingLine; offer?: string; why?: Categorized } => {
    const o = overrides[row.line] ?? {}
    const duplicate = duplicates.get(row.line)
    if (duplicate && !o.include) return { kind: 'skip', duplicate }
    const match = row.amount > 0 ? paychecks.find((p) => matchesNetPay(p.paycheck, row.amount)) : undefined
    if (match && o.paycheck !== false) {
      return {
        kind: 'paycheck',
        wagesAcctId: match.wages.id,
        paycheck: match.paycheck,
        offer: (match.wages.roleAttrs.employer as string | undefined) ?? match.wages.name,
        ...(duplicate ? { duplicate } : {}),
      }
    }
    const why = categories.get(row.line)
    const counter = o.counter ?? why?.acctId ?? (row.amount < 0 ? moneyOut : moneyIn)
    return {
      kind: 'transfer',
      counterAcctId: counter,
      needsReview: o.counter === undefined && (why?.needsReview ?? true),
      vndrId: why?.vndrId,
      ...(why ? { why } : {}),
      ...(match ? { offer: (match.wages.roleAttrs.employer as string | undefined) ?? match.wages.name } : {}),
      ...(duplicate ? { duplicate } : {}),
    }
  }
  const plans = rows.map((r) => ({ row: r, plan: planFor(r) }))
  const toImport = plans.filter((p) => p.plan.kind !== 'skip')
  const missingCounter = toImport.some((p) => p.plan.kind === 'transfer' && !p.plan.counterAcctId)
  // A skipped duplicate whose date differs moves to the bank's date, unless the user keeps theirs [FR-IMP-2].
  const moves = plans.flatMap(({ row, plan }) => {
    const move = plan.kind === 'skip' && plan.duplicate ? dateMove(row, plan.duplicate) : null
    return move && !overrides[row.line]?.keepDate ? [move] : []
  })
  const setOverride = (
    line: number,
    patch: Partial<{ counter: string; include: boolean; paycheck: boolean; keepDate: boolean }>,
  ) => setOverrides((o) => ({ ...o, [line]: { ...o[line], ...patch } }))

  const chooseAccount = (id: string) => {
    setAcctId(id)
    setOverrides({})
    const last = settings.csvMappingByAccount[id]
    if (last && settings.csvMappings.some((m) => m.name === last)) setMappingName(last)
  }
  const saveMapping = () => {
    const parsed = csvMappingSchema.safeParse(draft)
    if (!parsed.success) return toast.error('Give the mapping a name first.')
    const others = settings.csvMappings.filter((m) => m.name !== parsed.data.name)
    settings.set({ csvMappings: [...others, parsed.data] })
    setMappingName(parsed.data.name)
    toast.success(`Saved the mapping ${parsed.data.name}`)
  }
  const doImport = async () => {
    const inputs = toImport
      .map((p) => importTransaction(p.row, acctId, p.plan, genTxnId()))
      .filter((x): x is Record<string, unknown> => x !== null)
    const target = accounts.find((a) => a.id === acctId)
    const ok = await runLedgerBatch(
      [
        ...inputs.map((input) => ({ entity: 'transactions' as const, method: 'createTransaction', input })),
        ...moves.map((input) => ({ entity: 'transactions' as const, method: 'patchTransaction', input })),
      ],
      'import',
    )
    if (!ok) return
    if (mappingName) settings.set({ csvMappingByAccount: { ...settings.csvMappingByAccount, [acctId]: mappingName } })
    toast.success(
      `Imported ${inputs.length} transaction${inputs.length === 1 ? '' : 's'} into ${target?.name ?? 'the account'}` +
        (moves.length > 0 ? ` and moved ${moves.length} to the bank’s date` : ''),
    )
    setText('')
    setFileName('')
    setOverrides({})
  }

  const columns = (preview[mapping.headerRows - 1] ?? preview[0] ?? []).map((h, i) => ({
    index: i,
    label: `Column ${i + 1}${mapping.headerRows > 0 && h ? `: ${h}` : preview[0]?.[i] ? ` (${preview[0][i]})` : ''}`,
  }))
  const columnSelect = (
    id: string,
    label: string,
    tip: string,
    value: number | undefined,
    onChange: (v: number | undefined) => void,
    optional = false,
  ) => (
    <div className="grid gap-1">
      <TipLabel htmlFor={id} tip={tip}>
        {label}
      </TipLabel>
      <select
        id={id}
        className={selectClass}
        disabled={saved !== undefined}
        value={value ?? ''}
        onChange={(e) => onChange(e.target.value === '' ? undefined : Number(e.target.value))}
      >
        {optional && <option value="">None</option>}
        {columns.map((c) => (
          <option key={c.index} value={c.index}>
            {c.label}
          </option>
        ))}
      </select>
    </div>
  )
  const set = (patch: Partial<CsvMapping>) => setDraft((d) => ({ ...d, ...patch }))

  return (
    <div className="flex max-w-6xl flex-col gap-4">
      <div className="flex flex-wrap items-end gap-3">
        <div className="grid gap-1">
          <TipLabel
            htmlFor="import-account"
            tip="The bank or card account the file is from. Each file goes into one account."
          >
            Account
          </TipLabel>
          <select
            id="import-account"
            className={selectClass}
            value={acctId}
            onChange={(e) => chooseAccount(e.target.value)}
          >
            <option value="">Choose an account</option>
            {targets.map(accountOption)}
          </select>
        </div>
        <div className="grid gap-1">
          <TipLabel
            htmlFor="import-file"
            tip="The file downloaded from the bank or card’s website: CSV, or OFX or QFX (Quicken or Money format)."
          >
            Bank file
          </TipLabel>
          <Input
            id="import-file"
            type="file"
            accept=".csv,.ofx,.qfx,text/csv"
            className="h-8 max-w-72"
            onChange={async (e) => {
              const f = e.target.files?.[0]
              if (!f) return
              setFileName(f.name)
              setText(await f.text())
              setOverrides({})
            }}
          />
        </div>
        {!ofx && (
          <div className="grid gap-1">
            <TipLabel
              htmlFor="import-mapping"
              tip="Which columns hold what. Save one mapping per bank, then reuse it every month."
            >
              Column mapping
            </TipLabel>
            <select
              id="import-mapping"
              className={selectClass}
              value={mappingName}
              onChange={(e) => setMappingName(e.target.value)}
            >
              <option value="">New mapping</option>
              {settings.csvMappings.map((m) => (
                <option key={m.name} value={m.name}>
                  {m.name}
                </option>
              ))}
            </select>
          </div>
        )}
      </div>

      {text && !ofx && !saved && (
        <fieldset className="flex flex-col gap-3 rounded-md border p-3">
          <legend className="px-1 font-medium text-sm">Columns in {fileName}</legend>
          <div className="flex flex-wrap items-end gap-3">
            <div className="grid gap-1">
              <TipLabel htmlFor="map-delimiter" tip="What separates the columns. Most files use commas.">
                Separator
              </TipLabel>
              <select
                id="map-delimiter"
                className={selectClass}
                value={draft.delimiter}
                onChange={(e) => set({ delimiter: e.target.value as CsvMapping['delimiter'] })}
              >
                <option value=",">Comma</option>
                <option value=";">Semicolon</option>
                <option value={'\t'}>Tab</option>
              </select>
            </div>
            <div className="grid gap-1">
              <TipLabel htmlFor="map-header" tip="How many rows at the top are headings, not transactions.">
                Heading rows
              </TipLabel>
              <Input
                id="map-header"
                type="number"
                min={0}
                max={20}
                className="h-8 w-20"
                value={draft.headerRows}
                onChange={(e) => set({ headerRows: Math.max(0, Number(e.target.value) || 0) })}
              />
            </div>
            <div className="grid gap-1">
              <TipLabel
                htmlFor="map-date-format"
                tip="How the file writes dates. 03/04/2025 is March 4 in month-first files and April 3 in day-first ones."
              >
                Date format
              </TipLabel>
              <select
                id="map-date-format"
                className={selectClass}
                value={draft.dateFormat}
                onChange={(e) => set({ dateFormat: e.target.value as CsvMapping['dateFormat'] })}
              >
                <option value="mdy">Month first (03/31/2025)</option>
                <option value="dmy">Day first (31/03/2025)</option>
                <option value="ymd">Year first (2025-03-31)</option>
              </select>
            </div>
          </div>
          <div className="flex flex-wrap items-end gap-3">
            {columnSelect(
              'map-date',
              'Date',
              'The date the bank posted the transaction. It becomes the transaction’s date.',
              draft.date,
              (v) => set({ date: v ?? 0 }),
            )}
            {columnSelect(
              'map-description',
              'Description',
              'The payee or description column.',
              draft.description,
              (v) => set({ description: v ?? 0 }),
            )}
            {columnSelect(
              'map-memo',
              'Memo',
              'Extra text added to the description, if the file has a memo column.',
              draft.memo,
              (v) => setDraft(({ memo: _m, ...d }) => ({ ...d, ...(v !== undefined ? { memo: v } : {}) })),
              true,
            )}
            {columnSelect(
              'map-check',
              'Check number',
              'The check number column, if there is one.',
              draft.checkNumber,
              (v) =>
                setDraft(({ checkNumber: _c, ...d }) => ({ ...d, ...(v !== undefined ? { checkNumber: v } : {}) })),
              true,
            )}
          </div>
          <div className="flex flex-wrap items-end gap-3">
            <div className="grid gap-1">
              <TipLabel
                htmlFor="map-amount-kind"
                tip="Whether amounts are one signed column, or separate money-in and money-out columns."
              >
                Amounts
              </TipLabel>
              <select
                id="map-amount-kind"
                className={selectClass}
                value={draft.amount.kind}
                onChange={(e) =>
                  set({
                    amount:
                      e.target.value === 'single'
                        ? { kind: 'single', column: 2, deposits: 'positive' }
                        : { kind: 'split', moneyOut: 2, moneyIn: 3 },
                  })
                }
              >
                <option value="single">One column</option>
                <option value="split">Money in and money out columns</option>
              </select>
            </div>
            {draft.amount.kind === 'single' ? (
              <>
                {columnSelect('map-amount', 'Amount', 'The amount column.', draft.amount.column, (v) =>
                  set({
                    amount: {
                      ...(draft.amount as { kind: 'single'; column: number; deposits: 'positive' }),
                      column: v ?? 0,
                    },
                  }),
                )}
                <div className="grid gap-1">
                  <TipLabel
                    htmlFor="map-sign"
                    tip="Most banks show deposits as positive. Some card exports show charges as positive instead."
                  >
                    Deposits are
                  </TipLabel>
                  <select
                    id="map-sign"
                    className={selectClass}
                    value={draft.amount.deposits}
                    onChange={(e) =>
                      set({
                        amount: {
                          ...(draft.amount as { kind: 'single'; column: number }),
                          kind: 'single',
                          deposits: e.target.value as 'positive' | 'negative',
                        },
                      })
                    }
                  >
                    <option value="positive">Positive</option>
                    <option value="negative">Negative</option>
                  </select>
                </div>
              </>
            ) : (
              <>
                {columnSelect(
                  'map-out',
                  'Money out',
                  'The column for withdrawals, charges and payments made.',
                  draft.amount.moneyOut,
                  (v) =>
                    set({
                      amount: {
                        ...(draft.amount as { kind: 'split'; moneyOut: number; moneyIn: number }),
                        moneyOut: v ?? 0,
                      },
                    }),
                )}
                {columnSelect(
                  'map-in',
                  'Money in',
                  'The column for deposits, refunds and payments received.',
                  draft.amount.moneyIn,
                  (v) =>
                    set({
                      amount: {
                        ...(draft.amount as { kind: 'split'; moneyOut: number; moneyIn: number }),
                        moneyIn: v ?? 0,
                      },
                    }),
                )}
              </>
            )}
          </div>
          <div className="flex flex-wrap items-end gap-2">
            <div className="grid gap-1">
              <TipLabel
                htmlFor="map-name"
                tip="A name for this mapping, such as the bank, so next month’s file uses it again."
              >
                Save as
              </TipLabel>
              <Input
                id="map-name"
                className="h-8 w-56"
                value={draft.name}
                onChange={(e) => set({ name: e.target.value })}
              />
            </div>
            <Button size="sm" variant="outline" disabled={!draft.name.trim()} onClick={saveMapping}>
              Save mapping
            </Button>
          </div>
        </fieldset>
      )}

      {result && !result.ok && (
        <section aria-label="Import errors" className="rounded-md border border-destructive p-3 text-sm">
          <p className="font-medium">Nothing can be imported until these lines are fixed or the mapping is changed:</p>
          <ul className="mt-1 list-disc pl-5">
            {result.errors.slice(0, 50).map((e) => (
              <li key={e.line}>
                Line {e.line}: {e.message}
              </li>
            ))}
          </ul>
          {result.errors.length > 50 && <p>… and {result.errors.length - 50} more.</p>}
        </section>
      )}

      {result?.ok && acctId && (
        <>
          <div className="flex flex-wrap items-end gap-3">
            <div className="grid gap-1">
              <TipLabel
                htmlFor="import-out"
                tip="Where money out goes when nothing better is known. These are flagged for review."
              >
                Money out to
              </TipLabel>
              <select
                id="import-out"
                className={selectClass}
                value={moneyOut}
                onChange={(e) => setMoneyOut(e.target.value)}
              >
                <option value="">Choose an account</option>
                {accounts.filter((a) => a.acctType === 'EXPENSE').map(accountOption)}
              </select>
            </div>
            <div className="grid gap-1">
              <TipLabel
                htmlFor="import-in"
                tip="Where money in comes from when nothing better is known. These are flagged for review."
              >
                Money in from
              </TipLabel>
              <select
                id="import-in"
                className={selectClass}
                value={moneyIn}
                onChange={(e) => setMoneyIn(e.target.value)}
              >
                <option value="">Choose an account</option>
                {accounts.filter((a) => a.acctType === 'INCOME').map(accountOption)}
              </select>
            </div>
            <Button
              disabled={!editable || (toImport.length === 0 && moves.length === 0) || missingCounter}
              onClick={() => void doImport()}
            >
              Import {toImport.length} transaction{toImport.length === 1 ? '' : 's'}
              {moves.length > 0 ? `, move ${moves.length} date${moves.length === 1 ? '' : 's'}` : ''}
            </Button>
            <span className="text-muted-foreground text-xs" data-testid="import-summary">
              {rows.length} in the file
              {duplicates.size > 0 ? `, ${duplicates.size} possible duplicate${duplicates.size === 1 ? '' : 's'}` : ''}
            </span>
          </div>
          <table aria-label="Transactions to import" className={TABLE.report}>
            <thead className={HEAD.report}>
              <tr className={HEAD_ROW}>
                <th className={thClass('report')}>Line</th>
                <th className={thClass('report')}>Date</th>
                <th className={thClass('report')}>Description</th>
                <th className={thClass('report', true)}>Amount</th>
                <th className={thClass('report')}>Account</th>
                <th className={thClass('report')}>Notes</th>
              </tr>
            </thead>
            <tbody>
              {plans.map(({ row, plan }) => (
                <tr key={row.line} className={cn(ROW.report, 'align-top')} data-line={row.line} data-plan={plan.kind}>
                  <td className={cn(tdClass('report'), 'text-muted-foreground')}>{row.line}</td>
                  <td className={cn(tdClass('report'), 'whitespace-nowrap')}>{formatDate(row.date)}</td>
                  <td className={tdClass('report')}>{row.description}</td>
                  <td className={tdClass('report', true)}>{formatCents(row.amount)}</td>
                  <td className={tdClass('report')}>
                    {plan.kind === 'transfer' && (
                      <select
                        aria-label={`Account for line ${row.line}`}
                        className={selectClass}
                        value={plan.counterAcctId}
                        onChange={(e) => setOverride(row.line, { counter: e.target.value })}
                      >
                        <option value="">Choose an account</option>
                        {accounts.filter((a) => a.id !== acctId && a.acctType !== 'EQUITY').map(accountOption)}
                      </select>
                    )}
                    {plan.kind === 'paycheck' && <span>Paycheck from {plan.offer}</span>}
                    {plan.kind === 'skip' && <span className="text-muted-foreground">Skipped</span>}
                  </td>
                  <td className={cn(tdClass('report'), 'text-xs')}>
                    {plan.duplicate && (
                      <div className="flex items-center gap-1">
                        <Checkbox
                          checked={overrides[row.line]?.include === true}
                          onCheckedChange={(v) => setOverride(row.line, { include: v === true })}
                          aria-label={`Import line ${row.line} anyway`}
                        />
                        Possible duplicate of {formatDate(plan.duplicate.date)} “{plan.duplicate.description}”. Import
                        anyway
                      </div>
                    )}
                    {plan.kind === 'skip' && plan.duplicate && plan.duplicate.date !== row.date && (
                      <div className="flex items-center gap-1" data-testid="date-move">
                        <Checkbox
                          checked={overrides[row.line]?.keepDate === true}
                          onCheckedChange={(v) => setOverride(row.line, { keepDate: v === true })}
                          aria-label={`Keep my date for line ${row.line}`}
                        />
                        {overrides[row.line]?.keepDate
                          ? `Keeps ${formatDate(plan.duplicate.date)}.`
                          : `Moves from ${formatDate(plan.duplicate.date)} to ${formatDate(row.date)}.`}{' '}
                        Keep my date
                      </div>
                    )}
                    {plan.offer && plan.kind !== 'skip' && (
                      <div className="flex items-center gap-1">
                        <Checkbox
                          checked={plan.kind === 'paycheck'}
                          onCheckedChange={(v) => setOverride(row.line, { paycheck: v === true })}
                          aria-label={`Enter line ${row.line} as a paycheck`}
                        />
                        Matches the net pay from {plan.offer}: enter as that paycheck
                      </div>
                    )}
                    {plan.kind === 'transfer' && overrides[row.line]?.counter === undefined && plan.why && (
                      <span className="text-muted-foreground" data-testid="categorized-by">
                        {categoryNote(plan.why, vendors)}
                        {plan.needsReview ? ' · Needs review' : ''}
                      </span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}
      {result?.ok && !acctId && <p className="text-muted-foreground text-sm">Choose the account the file is from.</p>}
    </div>
  )
}

function categoryNote(why: Categorized, vendors: { id: string; name: string }[]): string {
  const vendor = vendors.find((v) => v.id === why.vndrId)?.name
  switch (why.source) {
    case 'rule':
      return `${vendor}, by rule`
    case 'vendor':
      return `${vendor}, its default account`
    case 'history':
      return `${vendor}, the account used before`
    case 'none':
      return 'Uncategorized'
  }
}
