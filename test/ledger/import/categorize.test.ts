import { describe, expect, test } from 'bun:test'
import { type CategorizeVendor, categorize, vendorHistory } from '@/ledger/import/categorize.ts'

// FR-IMP-3, D: OQ-IMP-2: rules, then the vendor's default account, then past use; anything guessed is flagged.

const vendors: CategorizeVendor[] = [
  { id: 'kroger', name: 'Kroger', defaultAcctId: 'groceries', matchPatterns: ['KROGER #'], isActive: true },
  { id: 'krogerFuel', name: 'Kroger Fuel', defaultAcctId: 'fuel', matchPatterns: ['KROGER FUEL'], isActive: true },
  { id: 'shell', name: 'Shell', isActive: true },
  { id: 'target', name: 'Target', defaultAcctId: 'household', isActive: true },
  { id: 'old', name: 'Old Diner', defaultAcctId: 'dining', isActive: false },
]
const history = vendorHistory(
  [
    { vndrId: 'shell', entries: [{ acctId: 'chk' }, { acctId: 'fuel' }] },
    { vndrId: 'shell', entries: [{ acctId: 'chk' }, { acctId: 'fuel' }] },
    { vndrId: 'shell', entries: [{ acctId: 'chk' }, { acctId: 'snacks' }] },
  ],
  'chk',
)
const ctx = { vendors, history, importAcctId: 'chk' }

describe('categorizing imported transactions', () => {
  test('1. a rule wins, the longest matching text first; a rule with a default account isn’t flagged', () => {
    expect(categorize('KROGER FUEL 0412 CHARLESTON', ctx)).toEqual({
      vndrId: 'krogerFuel',
      acctId: 'fuel',
      source: 'rule',
      needsReview: false,
    })
    expect(categorize('kroger #512 groceries', ctx)).toMatchObject({ vndrId: 'kroger', source: 'rule' })
  })

  test('2. without a rule, a vendor named in the text gives its default account, flagged for review', () => {
    expect(categorize('POS TARGET T-1234', ctx)).toEqual({
      vndrId: 'target',
      acctId: 'household',
      source: 'vendor',
      needsReview: true,
    })
  })

  test('3. a vendor without a default account gets the account used most with it before, flagged', () => {
    expect(categorize('SHELL OIL 5730', ctx)).toEqual({
      vndrId: 'shell',
      acctId: 'fuel',
      source: 'history',
      needsReview: true,
    })
  })

  test('nothing known: uncategorized and flagged; inactive vendors and partial words don’t match', () => {
    expect(categorize('COFFEE SHOP', ctx)).toEqual({ source: 'none', needsReview: true })
    expect(categorize('OLD DINER', ctx)).toEqual({ source: 'none', needsReview: true })
    expect(categorize('SEASHELLS', ctx)).toEqual({ source: 'none', needsReview: true })
  })

  test('the account being imported into is never the other side', () => {
    const self = [{ id: 'v', name: 'Transfer', defaultAcctId: 'chk', isActive: true }]
    expect(categorize('TRANSFER', { vendors: self, history: new Map(), importAcctId: 'chk' })).toEqual({
      vndrId: 'v',
      source: 'vendor',
      needsReview: true,
    })
  })
})
