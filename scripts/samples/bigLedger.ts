// A generated household ledger for the report speed check [NFR-RPT-1, NFR-TEST-17]: ten years of a two-earner
// household's transactions, about 30,000 of them, ending on a given date. Deterministic (a seeded generator), so
// every run gets the same ledger. Synthetic data only.
//
// It returns store commands (all creates, so they can go in batches): categories, accounts with roles, vendors,
// transactions and monthly balance checks. Usage from a test:
//   const commands = bigLedgerCommands({ end: '2026-11-30' })
// or as a CLI that prints counts: bun scripts/samples/bigLedger.ts [end] [years]

export interface Command {
  entity: string
  method: string
  input: Record<string, unknown>
}

const roots = {
  ASSET: 'actgassets000000000000000000',
  LIABILITY: 'actgliabilities0000000000000',
  INCOME: 'actgincome000000000000000000',
  EXPENSE: 'actgexpenses0000000000000000',
} as const
const netWorth = 'acctnetworth0000000000000000'
type Type = keyof typeof roots

/** mulberry32: a small, fast seeded generator. */
function random(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const day = (iso: string) => Date.parse(`${iso}T00:00:00Z`) / 86_400_000
const iso = (d: number) => new Date(d * 86_400_000).toISOString().slice(0, 10)

/** A CUID2-shaped id from a prefix and a counter. */
const id = (prefix: string, n: number) => `${prefix}${n.toString(36).padStart(24, '0')}`

interface Spend {
  key: string
  name: string
  category: string
  role: string
  /** Purchases per day, on average. */
  rate: number
  /** Typical amount in dollars, and how much it varies (a fraction). */
  amount: number
  spread: number
  vendors: number
  /** Paid from checking rather than a card. */
  checking?: boolean
}

/** Scales everyday purchases so ten years come to about 30,000 transactions. */
const busy = 1.4

const spending: Spend[] = [
  {
    key: 'groceries',
    name: 'Groceries',
    category: 'Food',
    role: 'essential-living',
    rate: 0.6,
    amount: 85,
    spread: 0.6,
    vendors: 6,
  },
  {
    key: 'dining',
    name: 'Restaurants',
    category: 'Food',
    role: 'discretionary',
    rate: 0.8,
    amount: 38,
    spread: 0.7,
    vendors: 25,
  },
  {
    key: 'coffee',
    name: 'Coffee',
    category: 'Food',
    role: 'discretionary',
    rate: 1.0,
    amount: 6,
    spread: 0.4,
    vendors: 5,
  },
  {
    key: 'fuel',
    name: 'Fuel',
    category: 'Transportation',
    role: 'essential-living',
    rate: 0.3,
    amount: 45,
    spread: 0.3,
    vendors: 6,
  },
  {
    key: 'parking',
    name: 'Parking',
    category: 'Transportation',
    role: 'essential-living',
    rate: 0.2,
    amount: 12,
    spread: 0.5,
    vendors: 4,
  },
  {
    key: 'clothing',
    name: 'Clothing',
    category: 'Shopping',
    role: 'discretionary',
    rate: 0.25,
    amount: 60,
    spread: 0.8,
    vendors: 12,
  },
  {
    key: 'household',
    name: 'Household goods',
    category: 'Shopping',
    role: 'essential-living',
    rate: 0.5,
    amount: 40,
    spread: 0.8,
    vendors: 15,
  },
  {
    key: 'online',
    name: 'Online orders',
    category: 'Shopping',
    role: 'discretionary',
    rate: 0.9,
    amount: 32,
    spread: 0.9,
    vendors: 8,
  },
  {
    key: 'books',
    name: 'Books and media',
    category: 'Entertainment',
    role: 'discretionary',
    rate: 0.15,
    amount: 18,
    spread: 0.6,
    vendors: 6,
  },
  {
    key: 'outings',
    name: 'Outings',
    category: 'Entertainment',
    role: 'discretionary',
    rate: 0.2,
    amount: 55,
    spread: 0.7,
    vendors: 15,
  },
  {
    key: 'pharmacy',
    name: 'Pharmacy',
    category: 'Health',
    role: 'medical-out-of-pocket',
    rate: 0.12,
    amount: 22,
    spread: 0.7,
    vendors: 3,
  },
  {
    key: 'doctor',
    name: 'Doctors',
    category: 'Health',
    role: 'medical-out-of-pocket',
    rate: 0.05,
    amount: 120,
    spread: 0.6,
    vendors: 6,
    checking: true,
  },
  {
    key: 'kids',
    name: 'Kids’ activities',
    category: 'Family',
    role: 'childcare',
    rate: 0.15,
    amount: 45,
    spread: 0.6,
    vendors: 8,
  },
  {
    key: 'gifts',
    name: 'Gifts',
    category: 'Giving',
    role: 'gifts-to-people',
    rate: 0.08,
    amount: 50,
    spread: 0.8,
    vendors: 10,
  },
  {
    key: 'home',
    name: 'Home repairs',
    category: 'Housing',
    role: 'home-maintenance',
    rate: 0.07,
    amount: 150,
    spread: 1.0,
    vendors: 10,
    checking: true,
  },
]

interface Bill {
  key: string
  name: string
  category: string
  role: string
  dayOfMonth: number
  amount: number
  spread: number
  card?: boolean
}

const bills: Bill[] = [
  {
    key: 'electric',
    name: 'Electric',
    category: 'Utilities',
    role: 'utilities',
    dayOfMonth: 5,
    amount: 140,
    spread: 0.3,
  },
  { key: 'water', name: 'Water', category: 'Utilities', role: 'utilities', dayOfMonth: 8, amount: 55, spread: 0.2 },
  {
    key: 'internet',
    name: 'Internet',
    category: 'Utilities',
    role: 'utilities',
    dayOfMonth: 12,
    amount: 70,
    spread: 0,
  },
  {
    key: 'phone',
    name: 'Phones',
    category: 'Utilities',
    role: 'utilities',
    dayOfMonth: 15,
    amount: 95,
    spread: 0.05,
    card: true,
  },
  {
    key: 'insurance',
    name: 'Home insurance',
    category: 'Housing',
    role: 'home-insurance',
    dayOfMonth: 20,
    amount: 110,
    spread: 0,
  },
  {
    key: 'auto',
    name: 'Car insurance',
    category: 'Transportation',
    role: 'essential-living',
    dayOfMonth: 22,
    amount: 130,
    spread: 0,
  },
  {
    key: 'streaming',
    name: 'Streaming',
    category: 'Entertainment',
    role: 'discretionary',
    dayOfMonth: 3,
    amount: 18,
    spread: 0,
    card: true,
  },
  {
    key: 'music',
    name: 'Music',
    category: 'Entertainment',
    role: 'discretionary',
    dayOfMonth: 9,
    amount: 11,
    spread: 0,
    card: true,
  },
  {
    key: 'gym',
    name: 'Gym',
    category: 'Health',
    role: 'discretionary',
    dayOfMonth: 1,
    amount: 45,
    spread: 0,
    card: true,
  },
  {
    key: 'church',
    name: 'Church',
    category: 'Giving',
    role: 'charitable-giving',
    dayOfMonth: 1,
    amount: 400,
    spread: 0,
  },
]

export function bigLedgerCommands({
  end,
  years = 10,
  seed = 2026,
}: {
  end: string
  years?: number
  seed?: number
}): Command[] {
  const rnd = random(seed)
  const commands: Command[] = []
  let n = 0
  const ctgIds = new Map<string, string>()
  const ctg = (name: string, acctType: Type) => {
    const key = `${acctType}:${name}`
    if (!ctgIds.has(key)) {
      const ctgId = id('actg', ++n)
      ctgIds.set(key, ctgId)
      commands.push({
        entity: 'accountCategories',
        method: 'createAccountCategory',
        input: { id: ctgId, parentCtgId: roots[acctType], acctType, name },
      })
    }
    return ctgIds.get(key)!
  }
  const acct = (
    name: string,
    acctType: Type,
    category: string,
    role: string,
    roleAttrs: Record<string, unknown> = {},
  ) => {
    const acctId = id('acct', ++n)
    commands.push({
      entity: 'accounts',
      method: 'createAccount',
      input: { id: acctId, parentCtgId: ctg(category, acctType), acctType, name, role, roleAttrs },
    })
    return acctId
  }
  const vendor = (name: string, defaultAcctId: string) => {
    const vndrId = id('vndr', ++n)
    commands.push({ entity: 'vendors', method: 'createVendor', input: { id: vndrId, name, defaultAcctId } })
    return vndrId
  }

  const checking = acct('Checking', 'ASSET', 'Bank', 'checking')
  const savings = acct('Savings', 'ASSET', 'Bank', 'savings')
  const brokerage = acct('Brokerage', 'ASSET', 'Investments', 'taxable-brokerage')
  const k401a = acct('401k (Pat)', 'ASSET', 'Investments', 'traditional-employer-plan')
  const k401b = acct('401k (Sam)', 'ASSET', 'Investments', 'traditional-employer-plan')
  const hsa = acct('HSA', 'ASSET', 'Investments', 'hsa')
  const house = acct('House', 'ASSET', 'Property', 'primary-home')
  const visa = acct('Visa', 'LIABILITY', 'Cards', 'credit-card')
  const amex = acct('Amex', 'LIABILITY', 'Cards', 'credit-card')
  const mortgage = acct('Mortgage', 'LIABILITY', 'Loans', 'mortgage')
  const wagesA = acct('Salary (Pat)', 'INCOME', 'Work', 'wages')
  const wagesB = acct('Salary (Sam)', 'INCOME', 'Work', 'wages')
  const match = acct('Employer match', 'INCOME', 'Work', 'employer-contributions')
  const interest = acct('Interest', 'INCOME', 'Investment income', 'interest')
  const dividends = acct('Dividends', 'INCOME', 'Investment income', 'dividends')
  const federal = acct('Federal', 'EXPENSE', 'Taxes', 'federal-income-tax')
  const state = acct('State', 'EXPENSE', 'Taxes', 'state-income-tax')
  const ss = acct('Social Security', 'EXPENSE', 'Taxes', 'social-security-tax')
  const medicare = acct('Medicare', 'EXPENSE', 'Taxes', 'medicare-tax')
  const propTax = acct('Property tax', 'EXPENSE', 'Taxes', 'property-tax')
  const mortInt = acct('Mortgage interest', 'EXPENSE', 'Housing', 'mortgage-interest', { loan: mortgage })
  const healthIns = acct('Health insurance', 'EXPENSE', 'Health', 'health-insurance')

  const spendAccts = spending.map((s) => {
    const acctId = acct(s.name, 'EXPENSE', s.category, s.role)
    const vendors = Array.from({ length: s.vendors }, (_, i) => vendor(`${s.name} ${i + 1}`, acctId))
    return { ...s, acctId, vendors }
  })
  const billAccts = bills.map((b) => {
    const acctId = acct(b.name, 'EXPENSE', b.category, b.role)
    return { ...b, acctId, vndrId: vendor(b.name, acctId) }
  })
  const employerA = vendor('Employer (Pat)', wagesA)
  const employerB = vendor('Employer (Sam)', wagesB)
  const bank = vendor('Home Lender', mortInt)

  const cents = (dollars: number, spread: number) =>
    Math.max(100, Math.round(dollars * (1 + spread * (rnd() * 2 - 1)) * 100))
  const txn = (
    postDate: string,
    description: string,
    entries: [string, number, number][],
    extra: Record<string, unknown> = {},
  ) =>
    commands.push({
      entity: 'transactions',
      method: 'createTransaction',
      input: {
        id: id('trxn', ++n),
        postDate,
        description,
        entries: entries.map(([acctId, debit, credit]) => ({ acctId, debit, credit })),
        ...extra,
      },
    })

  const last = day(end)
  const first = day(`${Number(end.slice(0, 4)) - years}-${end.slice(5, 10)}`) + 1
  const startIso = iso(first)
  txn(startIso, 'Opening balances', [
    [checking, 800000, 0],
    [savings, 2000000, 0],
    [house, 35000000, 0],
    [mortgage, 0, 28000000],
    [netWorth, 0, 9800000],
  ])
  let mortgageBalance = 28000000
  let savingsBalance = 2000000
  const cardDebt = new Map([
    [visa, 0],
    [amex, 0],
  ])
  const today = last
  for (let d = first; d <= last; d++) {
    const date = iso(d)
    const dom = Number(date.slice(8, 10))
    const weekday = new Date(d * 86_400_000).getUTCDay()
    const yearsIn = (d - first) / 365
    const raise = 1.03 ** Math.floor(yearsIn) // 3% a year
    // Paychecks every other Friday, for both earners.
    if (weekday === 5 && Math.floor((d - first) / 7) % 2 === 0) {
      for (const [wages, employer, gross, plan] of [
        [wagesA, employerA, 3600, k401a],
        [wagesB, employerB, 2800, k401b],
      ] as const) {
        const g = Math.round(gross * raise * 100)
        const fed = Math.round(g * 0.12)
        const st = Math.round(g * 0.05)
        const sst = Math.round(g * 0.062)
        const med = Math.round(g * 0.0145)
        const k = Math.round(g * 0.06)
        const hi = 12000
        const hsaIn = 5000
        const net = g - fed - st - sst - med - k - hi - hsaIn
        const m = Math.round(g * 0.03)
        txn(
          date,
          'Paycheck',
          [
            [wages, 0, g],
            [federal, fed, 0],
            [state, st, 0],
            [ss, sst, 0],
            [medicare, med, 0],
            [plan, k, 0],
            [healthIns, hi, 0],
            [hsa, hsaIn, 0],
            [checking, net, 0],
            [plan, m, 0],
            [match, 0, m],
          ],
          { vndrId: employer, clearedDate: date },
        )
      }
    }
    // Monthly: mortgage, bills, card payments, savings, interest, dividends, revaluations.
    if (dom === 1) {
      const interestPart = Math.round(mortgageBalance * 0.0045)
      const principal = Math.min(mortgageBalance, 210000 - interestPart)
      mortgageBalance -= principal
      txn(
        date,
        'Mortgage payment',
        [
          [mortgage, principal, 0],
          [mortInt, interestPart, 0],
          [checking, 0, interestPart + principal],
        ],
        {
          vndrId: bank,
          clearedDate: date,
        },
      )
      txn(
        date,
        'To savings',
        [
          [savings, 50000, 0],
          [checking, 0, 50000],
        ],
        { clearedDate: date },
      )
      txn(
        date,
        'To brokerage',
        [
          [brokerage, 100000, 0],
          [checking, 0, 100000],
        ],
        { clearedDate: date },
      )
    }
    for (const b of billAccts) {
      if (dom !== b.dayOfMonth) continue
      const amount = cents(b.amount * raise, b.spread)
      const from = b.card ? visa : checking
      if (b.card) cardDebt.set(visa, cardDebt.get(visa)! + amount)
      txn(
        date,
        b.name,
        [
          [b.acctId, amount, 0],
          [from, 0, amount],
        ],
        { vndrId: b.vndrId, clearedDate: date },
      )
    }
    if (dom === 25) {
      for (const card of [visa, amex]) {
        const owed = cardDebt.get(card)!
        if (owed <= 0) continue
        cardDebt.set(card, 0)
        txn(
          date,
          'Card payment',
          [
            [card, owed, 0],
            [checking, 0, owed],
          ],
          { clearedDate: date },
        )
      }
    }
    if (iso(d + 1).slice(8, 10) === '01') {
      // The month's last day: interest, dividends, the brokerage's market value, and a savings balance check.
      const earned = Math.round(savingsBalance * 0.003)
      savingsBalance += earned
      txn(
        date,
        'Interest',
        [
          [savings, earned, 0],
          [interest, 0, earned],
        ],
        { clearedDate: date },
      )
      const div = Math.round(300000 * raise)
      txn(
        date,
        'Dividends',
        [
          [brokerage, div, 0],
          [dividends, 0, div],
        ],
        { clearedDate: date },
      )
      const change = Math.round((rnd() - 0.4) * 800000)
      txn(
        date,
        'Market value',
        change >= 0
          ? [
              [brokerage, change, 0],
              [netWorth, 0, change],
            ]
          : [
              [brokerage, 0, -change],
              [netWorth, -change, 0],
            ],
      )
      if (date.slice(5, 7) === '12') {
        txn(date, 'Home value', [
          [house, 1000000, 0],
          [netWorth, 0, 1000000],
        ])
        txn(
          date,
          'Property tax',
          [
            [propTax, 420000, 0],
            [checking, 0, 420000],
          ],
          { clearedDate: date },
        )
      }
      commands.push({
        entity: 'balanceAssertions',
        method: 'createBalanceAssertion',
        input: { id: id('asrt', ++n), acctId: savings, assertionDate: date, balance: savingsBalance },
      })
    }
    // Everyday spending, mostly on cards.
    for (const s of spendAccts) {
      // On average `rate` purchases a day (scaled to a busy household): the whole part, plus one more by chance.
      const rate = s.rate * busy
      const count = Math.floor(rate) + (rnd() < rate - Math.floor(rate) ? 1 : 0)
      for (let i = 0; i < count; i++) {
        const amount = cents(s.amount * raise, s.spread)
        const card = s.checking ? checking : rnd() < 0.6 ? visa : amex
        if (card !== checking) cardDebt.set(card, cardDebt.get(card)! + amount)
        const recent = today - d < 30
        txn(
          date,
          s.name,
          [
            [s.acctId, amount, 0],
            [card, 0, amount],
          ],
          {
            vndrId: s.vendors[Math.floor(rnd() * s.vendors.length)],
            // The last month's purchases haven't all cleared, and a few imported ones need review.
            ...(recent && rnd() < 0.5 ? {} : { clearedDate: date }),
            ...(recent && rnd() < 0.1 ? { needsReview: true } : {}),
          },
        )
      }
    }
  }
  return commands
}

if (import.meta.main) {
  const [end = '2026-11-30', years = '10'] = process.argv.slice(2)
  const commands = bigLedgerCommands({ end, years: Number(years) })
  const counts = new Map<string, number>()
  for (const c of commands) counts.set(c.entity, (counts.get(c.entity) ?? 0) + 1)
  console.log(Object.fromEntries(counts))
}
