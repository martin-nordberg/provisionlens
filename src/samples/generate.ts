import { CURRENT_SCHEMA_VERSION, PlanDocument, type PlanDocumentInput } from '@/schema/model.ts'
import type { SampleAdult, SampleDef } from './definitions.ts'

// The sample generator [FR-HLP-1, D: OQ-HLP-3, D: OQ-HLP-7, NFR-TEST-12]: turns a sample's seeded parameters into a
// complete household for a given "today": accounts with roles and vendors; about three years of transactions (pay,
// bills, card purchases and payments, loan payments, saving, Social Security and pensions, investment changes) with
// monthly balance checks; this year's budget and next year's draft; and a plan with goals that takes its spending from
// the budget. Deterministic for a seed and a date, so a sample regenerates identically; amounts are integer cents in
// the ledger and dollars in the plan. Synthetic only.

export interface SampleCommand {
  entity: string
  method: string
  input: Record<string, unknown>
}

export interface SampleBuild {
  commands: SampleCommand[]
  plan: PlanDocument
  /** Ledger account ids by the sample's keys (for tests). */
  accounts: Map<string, string>
}

const ROOTS = {
  ASSET: 'actgassets000000000000000000',
  LIABILITY: 'actgliabilities0000000000000',
  INCOME: 'actgincome000000000000000000',
  EXPENSE: 'actgexpenses0000000000000000',
} as const
const NET_WORTH = 'acctnetworth0000000000000000'
type Type = keyof typeof ROOTS

/** mulberry32: a small seeded generator. */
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

const pad = (n: number) => String(n).padStart(2, '0')
const lastDay = (y: number, m: number) => new Date(Date.UTC(y, m, 0)).getUTCDate()
const date = (y: number, m: number, d: number) => `${y}-${pad(m)}-${pad(Math.min(d, lastDay(y, m)))}`

/** Pay and amounts grow about 3% a year: an amount "today" in an earlier year. */
const GROWTH = 0.03
/** Withholding and payroll rates for the samples' paychecks (approximate, for the ledger history only). */
const FEDERAL = 0.11
const SC_STATE = 0.04
const SS_RATE = 0.062
const MEDICARE_RATE = 0.0145
/** Investment returns for the monthly revaluations: a yearly mean and a monthly spread. */
const RETURN = 0.065
const SPREAD = 0.025

export function buildSample(def: SampleDef, today: string): SampleBuild {
  const rnd = random(def.seed)
  const Y = Number(today.slice(0, 4))
  const startYear = Y - 2
  const commands: SampleCommand[] = []
  let n = 0
  const id = (prefix: string) => `${prefix}${(++n).toString(36).padStart(24, '0')}`
  const ids = new Map<string, string>()
  const types = new Map<string, Type>()
  const bal = new Map<string, number>()
  const ctgIds = new Map<string, string>()
  const stateTax = def.state === 'SC'

  // ---- accounts ----
  const ctg = (name: string, t: Type) => {
    const key = `${t}:${name}`
    if (!ctgIds.has(key)) {
      const ctgId = id('actg')
      ctgIds.set(key, ctgId)
      commands.push({
        entity: 'accountCategories',
        method: 'createAccountCategory',
        input: { id: ctgId, parentCtgId: ROOTS[t], acctType: t, name },
      })
    }
    return ctgIds.get(key)!
  }
  const acct = (key: string, name: string, t: Type, category: string, role: string, roleAttrs: object = {}) => {
    const acctId = id('acct')
    ids.set(key, acctId)
    types.set(key, t)
    bal.set(key, 0)
    commands.push({
      entity: 'accounts',
      method: 'createAccount',
      input: { id: acctId, parentCtgId: ctg(category, t), acctType: t, name, role, roleAttrs },
    })
    return acctId
  }
  const vendors = new Map<string, string>()
  const vendor = (name: string, acctKey: string) => {
    if (vendors.has(name)) return vendors.get(name)!
    const vndrId = id('vndr')
    vendors.set(name, vndrId)
    commands.push({
      entity: 'vendors',
      method: 'createVendor',
      input: { id: vndrId, name, defaultAcctId: ids.get(acctKey) },
    })
    return vndrId
  }

  const owner = (i: number) => (i === 0 ? 'person1' : 'person2')
  acct('cash', 'Checking', 'ASSET', 'Bank', 'checking', { owner: 'joint' })
  acct('savings', 'Savings', 'ASSET', 'Bank', 'savings', { owner: 'joint' })
  acct('card', 'Credit card', 'LIABILITY', 'Cards', 'credit-card')
  if (def.balances.brokerage !== undefined || def.monthlySaving.brokerage)
    acct('brokerage', 'Brokerage', 'ASSET', 'Investments', 'taxable-brokerage', { owner: 'joint' })
  if (def.balances.home !== undefined) {
    acct('home', 'Home', 'ASSET', 'Property', 'primary-home', { costBasis: Math.round(def.balances.home * 70) })
    // Upkeep is budgeted, a yearly 1% of the home's value, and paid as it comes (no transactions) [P15.4].
    acct('upkeep', 'Home upkeep', 'EXPENSE', 'Housing', 'home-maintenance')
  }
  // A rental condo [P15.5]: its rent, property tax and insurance are linked to it, so they're its flows in the plan.
  const rental = def.rental
  if (rental) {
    acct('rental', rental.name, 'ASSET', 'Property', 'other-real-estate', { costBasis: Math.round(rental.basis * 100) })
    acct('rentIn', `${rental.name} rent`, 'INCOME', 'Rental', 'rental-income', { property: ids.get('rental') })
    acct('rentTax', `${rental.name} property tax`, 'EXPENSE', 'Rental', 'property-tax', { home: ids.get('rental') })
    acct('rentIns', `${rental.name} insurance`, 'EXPENSE', 'Rental', 'home-insurance', { property: ids.get('rental') })
  }
  if (def.balances.college !== undefined || def.monthlySaving.college) {
    const child = def.dependents[0]?.name ?? 'Child'
    acct('college', `${child}’s 529`, 'ASSET', 'Education savings', 'plan-529', { beneficiary: child })
  }
  const working = def.adults.some((a) => a.salary || a.selfEmployed)
  if (working) {
    acct('federal', 'Federal income tax', 'EXPENSE', 'Taxes', 'federal-income-tax')
    if (stateTax) acct('state', 'State income tax', 'EXPENSE', 'Taxes', 'state-income-tax')
  }
  if (def.adults.some((a) => a.claiming || a.pension) && !ids.has('federal'))
    acct('federal', 'Federal income tax', 'EXPENSE', 'Taxes', 'federal-income-tax')
  // A wages account's attributes; its paycheck template is added below, once the accounts it pays into exist [P15.7].
  const wageAttrs = new Map<number, Record<string, unknown>>()
  const wagesAttrs = (i: number, who: string) => {
    const attrs: Record<string, unknown> = { owner: who }
    wageAttrs.set(i, attrs)
    return attrs
  }
  def.adults.forEach((a, i) => {
    const p = i + 1
    const who = owner(i)
    if (a.salary) {
      acct(`wages${p}`, `Salary (${a.name})`, 'INCOME', 'Work', 'wages', wagesAttrs(i, who))
      acct(`k401_${p}`, `401(k) (${a.name})`, 'ASSET', 'Retirement', 'traditional-employer-plan', {
        owner: who,
        job: ids.get(`wages${p}`),
        contributionRate: a.contribution ?? 0,
      })
      acct(`ss${p}`, `Social Security tax (${a.name})`, 'EXPENSE', 'Taxes', 'social-security-tax', { owner: who })
      acct(`medicare${p}`, `Medicare tax (${a.name})`, 'EXPENSE', 'Taxes', 'medicare-tax', { owner: who })
    }
    if (a.selfEmployed) {
      acct(`biz${p}`, `${a.name}’s business`, 'INCOME', 'Work', 'self-employment-income', { owner: who })
      acct(`setax${p}`, `Self-employment tax (${a.name})`, 'EXPENSE', 'Taxes', 'self-employment-tax', { owner: who })
      acct(`est${p}`, 'Estimated tax payments', 'EXPENSE', 'Taxes', 'estimated-tax-federal')
      acct(`sep${p}`, `SEP IRA (${a.name})`, 'ASSET', 'Retirement', 'sep-ira', {
        owner: who,
        business: ids.get(`biz${p}`),
      })
    }
    if (a.claiming)
      acct(`ssb${p}`, `Social Security (${a.name})`, 'INCOME', 'Retirement income', 'social-security-benefits', {
        owner: who,
      })
    // The pension's payout facts, as from its statement: paid since the ledger's first year, with a COLA [P15.6].
    if (a.pension)
      acct(`pension${p}`, `Pension (${a.name})`, 'INCOME', 'Retirement income', 'pension', {
        owner: who,
        monthly: Math.round(a.pension * (1 + GROWTH) ** (startYear - Y) * 100),
        startDate: `${startYear}-01-01`,
        cola: GROWTH,
      })
    // A pension still to start, its choice still to make: payments start the month after retirement [P15.12].
    if (a.pensionChoice) {
      const retireMonth = (Y - a.age + (a.retireAge ?? 65)) * 12 + ((def.seed + i) % 12)
      const start = `${Math.floor((retireMonth + 1) / 12)}-${pad(((retireMonth + 1) % 12) + 1)}-01`
      const pc = a.pensionChoice
      const annuity = (monthly: number, survivorPercent: number) => ({
        kind: 'annuity',
        monthly: monthly * 100,
        startDate: start,
        survivorPercent,
      })
      acct(`pension${p}`, `Pension (${a.name})`, 'INCOME', 'Retirement income', 'pension', {
        owner: who,
        choice: {
          options: [
            annuity(pc.singleLife, 0),
            annuity(pc.joint50, 0.5),
            annuity(pc.joint100, 1),
            { kind: 'lump-sum', amount: pc.lumpSum * 100, date: start },
          ],
        },
      })
    }
    // A non-qualified deferred annuity and the income annuity it could buy, with keep-or-annuitize still to decide
    // [P17.5, FR-RET-10 to FR-RET-12]. The quotes use the whole balance as their premium.
    const da = i === 0 ? def.deferredAnnuity : undefined
    if (da && def.balances[`annuity${p}`] !== undefined) {
      acct(`annuity${p}`, da.name, 'ASSET', 'Retirement', 'deferred-annuity', {
        owner: who,
        basis: da.basis * 100,
        fee: 0.0125,
      })
      const start = `${Y - a.age + da.annuitizeAge}-01-01`
      const premium = (def.balances[`annuity${p}`] ?? 0) * 100
      const quote = (monthly: number, survivorPercent: number) => ({
        kind: 'annuity',
        monthly: monthly * 100,
        startDate: start,
        survivorPercent,
        quotePremium: premium,
      })
      acct(`spia${p}`, `Income annuity (${a.name})`, 'INCOME', 'Retirement income', 'annuity', {
        owner: who,
        fundedBy: ids.get(`annuity${p}`),
        nonQualified: true,
        exclusionRatio: da.exclusionRatio,
        choice: { options: [{ kind: 'keep' }, quote(da.singleLife, 0), quote(da.joint100, 1)] },
      })
    }
    if (def.balances[`roth${p}`] !== undefined || (def.monthlySaving.roth && i === 0))
      acct(`roth${p}`, `Roth IRA (${a.name})`, 'ASSET', 'Retirement', 'roth-ira', { owner: who })
    if (def.balances[`ira${p}`] !== undefined)
      acct(`ira${p}`, `IRA (${a.name})`, 'ASSET', 'Retirement', 'traditional-ira', { owner: who })
  })
  acct('health', 'Health insurance', 'EXPENSE', 'Health', 'health-insurance', { preTax: working })
  if (def.adults.some((a) => a.claiming))
    acct('medicarePrem', 'Medicare premiums', 'EXPENSE', 'Health', 'medicare-premiums', { owner: 'person1' })
  acct('interest', 'Interest', 'INCOME', 'Investment income', 'interest')
  for (const l of def.loans) {
    acct(l.key, l.name, 'LIABILITY', 'Loans', l.role, {
      rate: l.rate,
      payment: Math.round(l.payment * 100),
      ...(l.role === 'mortgage' && ids.has('home') ? { securedBy: ids.get('home') } : {}),
    })
    const interestRole =
      l.role === 'mortgage'
        ? 'mortgage-interest'
        : l.role === 'federal-student-loan'
          ? 'student-loan-interest'
          : 'other-interest'
    acct(`${l.key}Int`, `${l.name} interest`, 'EXPENSE', l.role === 'mortgage' ? 'Housing' : 'Interest', interestRole, {
      loan: ids.get(l.key),
    })
  }
  const spends = def.spending.map((s, i) => {
    const key = `spend${i}`
    acct(key, s.name, 'EXPENSE', s.category, s.role, s.role === 'property-tax' ? { home: ids.get('home') } : {})
    return { ...s, key }
  })

  // ---- transactions ----
  const add = (key: string, debit: number, credit: number) => {
    const t = types.get(key)
    const sign = t === 'ASSET' || t === 'EXPENSE' ? 1 : -1
    bal.set(key, (bal.get(key) ?? 0) + sign * (debit - credit))
  }
  const txn = (when: string, description: string, entries: [string, number, number][], vndr?: string) => {
    if (when > today) return
    const lines = entries.filter(([, d, c]) => d !== 0 || c !== 0)
    for (const [k, d, c] of lines) if (k !== 'networth') add(k, d, c)
    commands.push({
      entity: 'transactions',
      method: 'createTransaction',
      input: {
        id: id('trxn'),
        date: when,
        description,
        ...(vndr ? { vndrId: vndr } : {}),
        entries: lines.map(([k, debit, credit]) => ({
          acctId: k === 'networth' ? NET_WORTH : ids.get(k)!,
          debit,
          credit,
        })),
      },
    })
  }
  const c = (dollars: number) => Math.round(dollars * 100)
  const grow = (y: number) => (1 + GROWTH) ** (y - Y)
  const vary = (x: number, spread: number) => x * (1 + spread * (rnd() * 2 - 1))

  // A paycheck in a year: gross to wages; withholding, payroll taxes, the 401(k) and premiums; net to checking.
  const paycheck = (
    a: SampleAdult,
    i: number,
    g: number,
  ): { gross: number; lines: [string, number][]; net: number } => {
    const p = i + 1
    const gross = c((a.salary! * g) / 24)
    const lines: [string, number][] = [
      [`k401_${p}`, Math.round(gross * (a.contribution ?? 0))],
      ['federal', Math.round(gross * FEDERAL)],
      ...(stateTax ? ([['state', Math.round(gross * SC_STATE)]] as [string, number][]) : []),
      [`ss${p}`, Math.round(gross * SS_RATE)],
      [`medicare${p}`, Math.round(gross * MEDICARE_RATE)],
      ['health', i === 0 ? c((def.healthPremium * g) / 2) : 0],
    ]
    return { gross, lines, net: gross - lines.reduce((t, [, x]) => t + x, 0) }
  }
  // Each job's template: this year's paycheck, twice a month (P15.7: the plan's salary and saving come from it).
  def.adults.forEach((a, i) => {
    const attrs = wageAttrs.get(i)
    if (!a.salary || !attrs) return
    const pc = paycheck(a, i, 1)
    // A patch, since the template refers to the 401(k), which refers to this job.
    commands.push({
      entity: 'accounts',
      method: 'patchAccount',
      input: {
        id: ids.get(`wages${i + 1}`)!,
        roleAttrs: {
          ...attrs,
          paycheck: {
            gross: pc.gross,
            frequency: 'semimonthly',
            deposit: ids.get('cash')!,
            deductions: pc.lines.filter(([, x]) => x > 0).map(([k, amount]) => ({ acctId: ids.get(k)!, amount })),
            employer: [],
          },
        },
      },
    })
  })

  // Opening balances on the first day.
  const start = date(startYear, 1, 1)
  for (const [key, v] of Object.entries(def.balances)) {
    if (!v || !ids.has(key)) continue
    txn(start, 'Opening balance', [
      [key, c(v), 0],
      ['networth', 0, c(v)],
    ])
  }
  if (rental)
    txn(start, 'Opening balance', [
      ['rental', c(rental.value), 0],
      ['networth', 0, c(rental.value)],
    ])
  for (const l of def.loans) {
    txn(start, 'Opening balance', [
      ['networth', c(l.balance), 0],
      [l.key, 0, c(l.balance)],
    ])
  }

  const employer = (a: SampleAdult) => vendor(`${a.name}’s employer`, `wages${def.adults.indexOf(a) + 1}`)
  const BUFFER = c(2_000 + def.spending.reduce((t, s) => t + s.monthly, 0) * 0.5)
  for (let y = startYear; y <= Y; y++) {
    for (let m = 1; m <= 12; m++) {
      if (date(y, m, 1) > today) break
      const g = grow(y)
      def.adults.forEach((a, i) => {
        const p = i + 1
        // Pay, twice a month.
        if (a.salary) {
          for (const d of [15, 31]) {
            const pc = paycheck(a, i, g)
            txn(
              date(y, m, d),
              'Paycheck',
              [
                ['cash', pc.net, 0],
                ...pc.lines.map(([k, x]) => [k, x, 0] as [string, number, number]),
                [`wages${p}`, 0, pc.gross],
              ],
              employer(a),
            )
          }
        }
        // Self-employment: monthly receipts, quarterly estimated taxes, a December SEP contribution.
        if (a.selfEmployed) {
          const profit = c(vary((a.selfEmployed * g) / 12, 0.25))
          txn(date(y, m, 28), 'Client payments', [
            ['cash', profit, 0],
            [`biz${p}`, 0, profit],
          ])
          if (m % 3 === 1) {
            const est = c((a.selfEmployed * g * 0.25) / 4)
            txn(date(y, m, 15), 'Estimated tax payment', [
              [`est${p}`, est, 0],
              ['cash', 0, est],
            ])
          }
          if (m === 12) {
            const sep = c(a.selfEmployed * g * 0.15)
            txn(date(y, 12, 20), 'SEP IRA contribution', [
              [`sep${p}`, sep, 0],
              ['cash', 0, sep],
            ])
          }
        }
        // Social Security, less the Medicare Part B premium; a pension, less withholding.
        if (a.claiming) {
          const benefit = c(a.claiming.monthly * g)
          const partB = c(202.9 * g)
          txn(date(y, m, 3), 'Social Security', [
            ['cash', benefit - partB, 0],
            ['medicarePrem', partB, 0],
            [`ssb${p}`, 0, benefit],
          ])
        }
        if (a.pension) {
          const amount = c(a.pension * g)
          const fed = Math.round(amount * 0.1)
          txn(date(y, m, 1), 'Pension', [
            ['cash', amount - fed, 0],
            ['federal', fed, 0],
            [`pension${p}`, 0, amount],
          ])
        }
      })
      // A retiree's yearly IRA withdrawal, with withholding.
      if (def.iraWithdrawal && m === 12 && ids.has('ira1')) {
        const w = c(def.iraWithdrawal * grow(y))
        txn(date(y, 12, 10), 'IRA distribution', [
          ['cash', w - Math.round(w * 0.1), 0],
          ['federal', Math.round(w * 0.1), 0],
          ['ira1', 0, w],
        ])
      }
      // Health insurance paid directly when nobody's paycheck carries it.
      if (!def.adults.some((a) => a.salary)) {
        const prem = c(def.healthPremium * g)
        txn(date(y, m, 2), 'Health insurance', [
          ['health', prem, 0],
          ['cash', 0, prem],
        ])
      }
      // Bills from checking, and purchases on the card.
      for (const s of spends) {
        if (s.card) {
          const count = 3 + Math.floor(rnd() * 4)
          let left = c(vary(s.monthly * g, 0.15))
          for (let k = 0; k < count; k++) {
            const amt = k === count - 1 ? left : Math.round(left / (count - k)) + Math.round((rnd() - 0.5) * 500)
            left -= amt
            if (amt <= 0) continue
            txn(
              date(y, m, 2 + Math.floor((26 * (k + rnd())) / count)),
              s.name,
              [
                [s.key, amt, 0],
                ['card', 0, amt],
              ],
              vendor(`${s.name} shop ${1 + Math.floor(rnd() * 3)}`, s.key),
            )
          }
        } else {
          const amt = c(vary(s.monthly * g, s.role === 'utilities' ? 0.2 : 0))
          txn(
            date(y, m, s.day ?? 10),
            s.name,
            [
              [s.key, amt, 0],
              ['cash', 0, amt],
            ],
            vendor(s.name, s.key),
          )
        }
      }
      if (rental) {
        const rent = c(rental.rent * g)
        txn(date(y, m, 3), `${rental.name} rent`, [
          ['cash', rent, 0],
          ['rentIn', 0, rent],
        ])
        for (const [key, monthly, day, what] of [
          ['rentTax', rental.propertyTax, 15, 'property tax'],
          ['rentIns', rental.insurance, 20, 'insurance'],
        ] as const) {
          const amt = c(monthly * g)
          txn(date(y, m, day), `${rental.name} ${what}`, [
            [key, amt, 0],
            ['cash', 0, amt],
          ])
        }
      }
      // The card is paid in full on the 25th.
      const owed = bal.get('card') ?? 0
      if (owed > 0)
        txn(date(y, m, 25), 'Card payment', [
          ['card', owed, 0],
          ['cash', 0, owed],
        ])
      // Loans: interest on the balance, the rest of the payment to principal.
      for (const l of def.loans) {
        const owedLoan = bal.get(l.key) ?? 0
        if (owedLoan <= 0) continue
        const interest = Math.round((owedLoan * l.rate) / 12)
        const pay = Math.min(owedLoan + interest, c(l.payment))
        txn(date(y, m, l.role === 'mortgage' ? 1 : 18), `${l.name} payment`, [
          [l.key, pay - interest, 0],
          [`${l.key}Int`, interest, 0],
          ['cash', 0, pay],
        ])
      }
      // Saving each month.
      const save = (key: string, amount: number | undefined) => {
        if (!amount || !ids.has(key)) return
        txn(date(y, m, 26), `Saving: ${key}`, [
          [key, c(amount * g), 0],
          ['cash', 0, c(amount * g)],
        ])
      }
      save('brokerage', def.monthlySaving.brokerage)
      save('roth1', def.monthlySaving.roth)
      save('college', def.monthlySaving.college)
      // Interest on savings, and checking kept near a buffer: the extra to savings, a shortfall from it.
      const savingsInt = Math.round(((bal.get('savings') ?? 0) * 0.035) / 12)
      txn(date(y, m, lastDay(y, m)), 'Interest', [
        ['savings', savingsInt, 0],
        ['interest', 0, savingsInt],
      ])
      const cash = bal.get('cash') ?? 0
      const extra = cash - BUFFER
      if (extra > c(100))
        txn(date(y, m, lastDay(y, m)), 'Transfer to savings', [
          ['savings', Math.round(extra * 0.8), 0],
          ['cash', 0, Math.round(extra * 0.8)],
        ])
      else if (extra < -c(100) && (bal.get('savings') ?? 0) > -extra)
        txn(date(y, m, lastDay(y, m)), 'Transfer from savings', [
          ['cash', -extra, 0],
          ['savings', 0, -extra],
        ])
      // Investment accounts change with the market at each month's end (revaluations against Net Worth).
      for (const key of ['brokerage', 'k401_1', 'k401_2', 'sep1', 'sep2', 'roth1', 'roth2', 'ira1', 'college']) {
        if (!ids.has(key)) continue
        const b = bal.get(key) ?? 0
        const change = Math.round(b * (RETURN / 12 + SPREAD * (rnd() * 2 - 1)))
        if (change === 0) continue
        txn(
          date(y, m, lastDay(y, m)),
          'Market change',
          change > 0
            ? [
                [key, change, 0],
                ['networth', 0, change],
              ]
            : [
                ['networth', -change, 0],
                [key, 0, -change],
              ],
        )
      }
      for (const key of ['home', 'rental'])
        if (ids.has(key) && m === 12) {
          const change = Math.round((bal.get(key) ?? 0) * 0.03)
          txn(date(y, 12, 31), key === 'home' ? 'Home value' : `${rental?.name} value`, [
            [key, change, 0],
            ['networth', 0, change],
          ])
        }
      // A balance check on checking at each month's end.
      const end = date(y, m, lastDay(y, m))
      if (end <= today)
        commands.push({
          entity: 'balanceAssertions',
          method: 'createBalanceAssertion',
          input: { id: id('asrt'), acctId: ids.get('cash'), assertionDate: end, balance: bal.get('cash') ?? 0 },
        })
    }
  }

  // ---- budgets: this year and next year's draft ----
  const budgetLines = (year: number, factor: number) => {
    const bdgtId = id('bdgt')
    commands.push({ entity: 'budgets', method: 'createBudget', input: { id: bdgtId, year } })
    const line = (key: string, description: string, monthly: number, day = 1) =>
      commands.push({
        entity: 'budgetLines',
        method: 'createBudgetLine',
        input: {
          id: id('bdln'),
          bdgtId,
          acctId: ids.get(key),
          description,
          pattern: {
            kind: 'recurring',
            amount: c(monthly * factor),
            frequency: { unit: 'month', every: 1, day },
            anchor: date(year, 1, day),
          },
        },
      })
    def.adults.forEach((a, i) => {
      const p = i + 1
      if (a.salary) line(`wages${p}`, `${a.name}’s pay`, a.salary / 12, 15)
      if (a.selfEmployed) line(`biz${p}`, `${a.name}’s business`, a.selfEmployed / 12, 28)
      if (a.claiming) line(`ssb${p}`, 'Social Security', a.claiming.monthly, 3)
      if (a.pension) line(`pension${p}`, 'Pension', a.pension, 1)
    })
    for (const s of spends) line(s.key, s.name, s.monthly, s.day ?? 10)
    line('health', 'Health insurance', def.healthPremium, 2)
    if (rental) {
      line('rentIn', `${rental.name} rent`, rental.rent, 3)
      line('rentTax', `${rental.name} property tax`, rental.propertyTax, 15)
      line('rentIns', `${rental.name} insurance`, rental.insurance, 20)
    }
    if (ids.has('upkeep'))
      commands.push({
        entity: 'budgetLines',
        method: 'createBudgetLine',
        input: {
          id: id('bdln'),
          bdgtId,
          acctId: ids.get('upkeep'),
          description: 'Home upkeep',
          pattern: {
            kind: 'recurring',
            amount: c((def.balances.home ?? 0) * 0.01 * factor),
            frequency: { unit: 'year', every: 1 },
            anchor: date(year, 6, 1),
          },
        },
      })
    // Loan payments at the role's payment, split into principal and interest by the loan's amortization, on the
    // days the ledger pays them (P15.3: the budget and the plan's debts agree).
    for (const l of def.loans)
      commands.push({
        entity: 'budgetLines',
        method: 'createBudgetLine',
        input: {
          id: id('bdln'),
          bdgtId,
          acctId: ids.get(l.key),
          description: `${l.name} payment`,
          pattern: { kind: 'loan-payment', day: l.role === 'mortgage' ? 1 : 18 },
        },
      })
  }
  budgetLines(Y, 1)
  budgetLines(Y + 1, 1 + GROWTH)

  return { commands, plan: samplePlan(def, today, ids), accounts: ids }
}

/** The sample's plan: the household, its work and saving, debts, home, goals; spending from the budget. */
function samplePlan(def: SampleDef, today: string, ids: Map<string, string>): PlanDocument {
  const Y = Number(today.slice(0, 4))
  const month = (seedOffset: number) => pad(1 + ((def.seed + seedOffset) % 12))
  const rel = (s: string | undefined) => {
    if (!s?.startsWith('+')) return s
    const [years, m] = s.slice(1).split('-')
    return `${Y + Number(years)}-${m}`
  }
  const person = (a: SampleAdult, i: number) => {
    const birthYear = Y - a.age
    const ss = a.claiming
      ? {
          status: 'claiming' as const,
          currentMonthly: a.claiming.monthly,
          claimedDate: `${birthYear + a.claiming.age}-${month(i)}`,
        }
      : { status: 'not_claiming' as const }
    const pay = a.salary ?? a.selfEmployed ?? 0
    const firstYear = Math.max(birthYear + 22, Y - 30)
    const earningsRecord =
      a.claiming || pay === 0
        ? []
        : Array.from({ length: Math.max(0, Y - firstYear) }, (_, k) => {
            const year = firstYear + k
            return {
              year,
              amount: Math.round(pay * (1 + GROWTH) ** (year - Y) * Math.min(1, 0.55 + 0.05 * (year - firstYear))),
            }
          })
    return { name: a.name, birthDate: `${birthYear}-${month(i)}-15`, sex: a.sex, ss, earningsRecord }
  }
  const linked = (key: string, type: string, extra: object = {}) =>
    ids.has(key) ? [{ id: key, label: undefined, type, ledgerAcctId: ids.get(key), ...extra }] : []
  const work = (a: SampleAdult | undefined, i: number) => {
    if (!a || (!a.salary && !a.selfEmployed)) return {}
    const p = i + 1
    // Pay and the 401(k) share come from the paycheck template (P15.7); the match is the plan's.
    return {
      retireAt: `${Y - a.age + (a.retireAge ?? 65)}-${month(i)}`,
      contributions: a.salary ? [{ ledgerAcctId: ids.get(`k401_${p}`)!, match: [{ rate: 1, upTo: 0.04 }] }] : [],
      businesses: a.selfEmployed
        ? [
            {
              label: `${a.name}’s business`,
              netProfit: a.selfEmployed,
              plan: { kind: 'sep', account: `sep${p}`, employerRate: 0.15 },
            },
          ]
        : [],
    }
  }
  const accounts = [
    ...linked('cash', 'cash', { owner: 'joint' }),
    ...linked('savings', 'cash', { owner: 'joint' }),
    ...linked('brokerage', 'taxable', { owner: 'joint' }),
    ...linked('college', 'education_529', { owner: 'joint' }),
    ...def.adults.flatMap((a, i) => {
      const p = i + 1
      const who = i === 0 ? 'person1' : 'person2'
      return [
        ...linked(`k401_${p}`, 'traditional_401k', { owner: who, currentEmployer: !!a.salary }),
        ...linked(`sep${p}`, 'traditional_ira', { owner: who }),
        ...linked(`roth${p}`, 'roth_ira', { owner: who }),
        ...linked(`ira${p}`, 'traditional_ira', { owner: who }),
      ]
    }),
  ]
  const input: PlanDocumentInput = {
    schemaVersion: CURRENT_SCHEMA_VERSION,
    household: {
      baseDate: `${Y + 1}-01`,
      state: def.state,
      people: {
        person1: person(def.adults[0], 0),
        ...(def.adults[1] ? { person2: person(def.adults[1], 1) } : {}),
      },
      dependents: def.dependents.map((d, i) => ({ name: d.name, birthDate: `${Y - d.age}-${month(i + 5)}-10` })),
    },
    scenarios: [
      {
        id: 'base',
        name: 'Base plan',
        accounts: accounts as never,
        work: { person1: work(def.adults[0], 0), person2: work(def.adults[1], 1) } as never,
        // Other real estate is its account; its costs and rent come from the budget's lines linked to it [P15.5].
        realEstate: def.rental ? [{ id: 'rental', ledgerAcctId: ids.get('rental') }] : [],
        // Debts and the mortgage are the loan accounts, with their roles' rates and payments [P15.3].
        debts: def.loans
          .filter((l) => ids.has(l.key) && (l.role !== 'mortgage' || ids.has('home')))
          .map((l) => ({ id: l.key, ledgerAcctId: ids.get(l.key) })),
        ...(ids.has('home')
          ? {
              // The home is its account: value and basis from the ledger, costs from the budget [P15.4]. The entered
              // costs are for spending that isn't from the budget.
              home: {
                ledgerAcctId: ids.get('home'),
                costs: {
                  propertyTax: (def.spending.find((s) => s.role === 'property-tax')?.monthly ?? 0) * 12,
                  insurance: (def.spending.find((s) => s.role === 'home-insurance')?.monthly ?? 0) * 12,
                  maintenance: (def.balances.home ?? 0) * 0.01,
                },
              },
            }
          : {}),
        healthcare: {
          pre65: {
            person1: {
              coverage: def.adults[0].salary ? 'employer' : 'cobra',
              cobraMonthly: def.healthPremium / (two(def) ? 2 : 1),
            },
            person2: {
              coverage: def.adults[1]?.salary ? 'employer' : 'cobra',
              cobraMonthly: two(def) ? def.healthPremium / 2 : 0,
            },
          },
        },
        ...(def.inheritance
          ? {
              inheritances: [
                {
                  label: `From ${def.inheritance.from}`,
                  heir: 'person2',
                  decedentBirthDate: `${Y - def.inheritance.age}-04-01`,
                  amounts: { nonIra: def.inheritance.amount },
                },
              ],
            }
          : {}),
        goals: def.goals.map((g) => ({
          ...g,
          ...(g.date ? { date: rel(g.date) } : {}),
          ...(g.end ? { end: rel(g.end) } : {}),
        })) as never,
        simulation: { paths: 1000, seed: def.seed },
      },
    ],
  }
  return PlanDocument.parse(input)
}

const two = (def: SampleDef) => def.adults.length === 2
