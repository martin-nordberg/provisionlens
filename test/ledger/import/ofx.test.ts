import { describe, expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import { genAcctCtgId } from '@/ledger/accountCategories/AcctCtgId.ts'
import { genAcctId } from '@/ledger/accounts/AcctId.ts'
import { type ExistingLine, findDuplicates, importTransaction } from '@/ledger/import/importRows.ts'
import { isOfx, parseOfx, parseOfxDate } from '@/ledger/import/ofx/parseOfx.ts'
import { genTxnId } from '@/ledger/transactions/TxnId.ts'
import { openBunDriver } from '@/store/driver/bunSqlite.ts'
import { createLedgerFile } from '@/store/ledger/ledgerFile.ts'
import { LedgerSession } from '@/store/ledger/session.ts'

// FR-IMP-1, FR-IMP-2, FR-IMP-4, FR-IMP-5: OFX (SGML) and QFX (XML) statements; re-imports caught by FITID.

const dir = new URL('../../fixtures/ofx/', import.meta.url).pathname
const bank = readFileSync(`${dir}bank.ofx`, 'utf8')
const card = readFileSync(`${dir}card.qfx`, 'utf8')

describe('parsing OFX', () => {
  test('recognizes OFX and QFX, and not CSV', () => {
    expect(isOfx(bank)).toBe(true)
    expect(isOfx(card)).toBe(true)
    expect(isOfx('Date,Description,Amount\n')).toBe(false)
  })

  test('OFX 1.x (SGML): dates, amounts, FITIDs, check numbers, entities; DTUSER is the posted date', () => {
    const r = parseOfx(bank)
    expect(r.ok).toBe(true)
    if (!r.ok) return
    expect(r.rows.map(({ line: _l, ...rest }) => rest)).toEqual([
      {
        clearedDate: '2026-01-06',
        postDate: '2026-01-04',
        description: 'CORNER GROCER #12 POS PURCHASE',
        code: '',
        amount: -4_217,
        fitId: '202601060001',
      },
      {
        clearedDate: '2026-01-10',
        postDate: '2026-01-10',
        description: 'CHECK 1043',
        code: '1043',
        amount: -120_000,
        fitId: '202601100002',
      },
      {
        clearedDate: '2026-01-15',
        postDate: '2026-01-15',
        description: 'ACME PAYROLL & CO',
        code: '',
        amount: 258_750,
        fitId: '202601150003',
      },
      {
        clearedDate: '2026-01-20',
        postDate: '2026-01-20',
        description: 'COFFEE SHOP',
        code: '',
        amount: -450,
        fitId: '202601200004',
      },
    ])
  })

  test('OFX 2.x (XML): a card charge is money out, a payment money in', () => {
    const r = parseOfx(card)
    expect(r.ok && r.rows.map((x) => [x.clearedDate, x.amount, x.fitId, x.description])).toEqual([
      ['2026-02-03', -6_320, 'FIT-CARD-1', 'SHELL OIL 5730'],
      ['2026-02-15', 50_000, 'FIT-CARD-2', 'PAYMENT - THANK YOU'],
    ])
  })

  test('all or nothing: bad transactions are named by line', () => {
    const bad = bank.replace('<TRNAMT>-1200.00', '<TRNAMT>12x').replace('<DTPOSTED>20260120', '<DTPOSTED>20261340')
    const r = parseOfx(bad)
    expect(r).toEqual({
      ok: false,
      errors: [
        { line: 17, message: 'TRNAMT “12x” isn’t an amount' },
        { line: 19, message: 'DTPOSTED “20261340” isn’t a date' },
      ],
    })
  })

  test('dates with times and time zones', () => {
    expect(parseOfxDate('20260229')).toBeNull()
    expect(parseOfxDate('20240229120000.000[-5:EST]')).toBe('2024-02-29')
  })
})

describe('importing OFX', () => {
  test('a synthetic OFX file imports, and re-importing it finds every transaction as a duplicate by FITID', async () => {
    const opened = await createLedgerFile(openBunDriver(), openBunDriver(), { password: undefined, deviceName: 'Test' })
    const session = new LedgerSession(opened.store, opened.origId, () => {})
    const ctg = genAcctCtgId()
    await session.command('accountCategories', 'createAccountCategory', {
      id: ctg,
      parentCtgId: 'actgassets000000000000000000',
      acctType: 'ASSET',
      name: 'Bank',
    })
    const checking = genAcctId()
    const other = genAcctId()
    await session.command('accounts', 'createAccount', {
      id: checking,
      parentCtgId: ctg,
      acctType: 'ASSET',
      name: 'Checking',
    })
    await session.command('accounts', 'createAccount', {
      id: other,
      parentCtgId: ctg,
      acctType: 'ASSET',
      name: 'Suspense',
    })

    const first = parseOfx(bank)
    if (!first.ok) throw new Error('parse failed')
    const inputs = first.rows.map((row) =>
      importTransaction(row, checking, { kind: 'transfer', counterAcctId: other, needsReview: true }, genTxnId()),
    )
    await session.commandBatch(inputs.map((input) => ({ entity: 'transactions', method: 'createTransaction', input })))

    const stored = await opened.store.svcs.transactions.findTransactionsByAccount(checking as never)
    expect(stored.map((t) => t.importId).sort()).toEqual(first.rows.map((r) => r.fitId).sort())
    const existing: ExistingLine[] = stored.map((t) => ({
      txnId: t.id,
      postDate: t.postDate,
      ...(t.clearedDate ? { clearedDate: t.clearedDate } : {}),
      amount: t.entries.filter((e) => e.acctId === checking).reduce((s, e) => s + e.debit - e.credit, 0),
      description: t.description,
      ...(t.importId ? { fitId: t.importId } : {}),
    }))
    const again = parseOfx(bank)
    if (!again.ok) throw new Error('parse failed')
    const dups = findDuplicates(again.rows, existing)
    expect(dups.size).toBe(again.rows.length)
    for (const row of again.rows)
      expect(stored.find((t) => t.id === dups.get(row.line)?.txnId)?.importId).toBe(row.fitId)
  })
})
