// Reference engine [NFR-TEST-7]: a deliberately simple, slow, independent implementation of the deterministic
// model in requirements §3-§6. It shares only the rule tables with the production engine. Everything else
// (dates, SS, tax, withdrawals, cash flow) is re-derived from the specification with plain loops, no caching,
// and plain bisection for the withdrawal solve.
import { federalRules, medicareRules, rmdRules, scRules, ssaRules } from '@/engine/rules/tables.ts'
import type { EngineHousehold } from '@/schema/model.ts'

type St = 'mfj' | 'single'

export type RefRow = {
  year: number
  ss: [number, number]
  totalTax: number
  drawn: number
  required: number
  liquid: number
  shortfall: number
}

// ---------- dates (month index = year*12 + month-1) ----------
const mi = (s: string) => {
  const [y, m] = s.split('-').map(Number)
  return y! * 12 + m! - 1
}
const parts = (s: string) => s.split('-').map(Number) as [number, number, number]

function ssaInfo(birth: string) {
  let [y, m, d] = parts(birth)
  d -= 1
  if (d === 0) {
    m -= 1
    if (m === 0) {
      m = 12
      y -= 1
    }
    d = new Date(Date.UTC(y, m, 0)).getUTCDate()
  }
  const attain0 = y * 12 + m - 1
  const fraTable: [number, number][] = [
    [1943, 792],
    [1955, 794],
    [1956, 796],
    [1957, 798],
    [1958, 800],
    [1959, 802],
    [1960, 804],
  ]
  let fra = 792
  for (const [yy, mm] of fraTable) if (y >= yy) fra = mm
  const survTable: [number, number][] = [
    [1945, 792],
    [1957, 794],
    [1958, 796],
    [1959, 798],
    [1960, 800],
    [1961, 802],
    [1962, 804],
  ]
  let sfra = 792
  for (const [yy, mm] of survTable) if (y >= yy) sfra = mm
  return {
    attain0,
    fraM: attain0 + fra,
    sfraM: attain0 + sfra,
    sfra,
    m70: attain0 + 840,
    med: attain0 + 780,
    by: parts(birth)[0],
    // Tax ages: a January 1 birthday counts as the day before (IRS Pub. 501).
    tby: parts(birth)[0] - (birth.slice(5, 10) === '01-01' ? 1 : 0),
  }
}

// ---------- SS ----------
const dime = (x: number) => Math.floor(x * 10 + 1e-7) / 10

function factorFor(claim: number, fraM: number, m70: number, withheld: number) {
  const early = fraM - claim
  if (early > 0) {
    const n = Math.max(0, early - withheld)
    return 1 - (Math.min(36, n) * 5) / 900 - (Math.max(0, n - 36) * 5) / 1200
  }
  return 1 + ((Math.min(claim, m70) - fraM) * 2) / 300
}

function awiOf(y: number, growth: number) {
  const last = ssaRules.latestAwiYear
  return ssaRules.awi(y) ?? ssaRules.awi(last)! * (1 + growth) ** (y - last)
}

function maxOf(y: number, growth: number) {
  if (ssaRules.taxableMax(y) !== undefined) return ssaRules.taxableMax(y)!
  let v = ssaRules.taxableMax(ssaRules.latestTaxableMaxYear)!
  for (let t = ssaRules.latestTaxableMaxYear + 1; t <= y; t++)
    v = Math.max(v, Math.round((60600 * awiOf(t - 2, growth)) / awiOf(1992, growth) / 300) * 300)
  return v
}

function basePiaRef(birth: string, earnings: Map<number, number>, through: number, growth: number) {
  const elig = Math.floor((ssaInfo(birth).attain0 + 744) / 12)
  const idx = elig - 2
  const vals: number[] = []
  for (const [y, a] of earnings) {
    if (y > through || y < 1951) continue
    const c = Math.min(a, maxOf(y, growth))
    vals.push(y < idx ? (c * awiOf(idx, growth)) / awiOf(y, growth) : c)
  }
  vals.sort((a, b) => b - a)
  const aime = Math.floor(vals.slice(0, 35).reduce((s, v) => s + v, 0) / 420)
  const r = awiOf(elig - 2, growth) / awiOf(1977, growth)
  const b1 = Math.round(180 * r)
  const b2 = Math.round(1085 * r)
  return {
    pia: dime(0.9 * Math.min(aime, b1) + 0.32 * Math.max(0, Math.min(aime, b2) - b1) + 0.15 * Math.max(0, aime - b2)),
    elig,
  }
}

// ---------- tax ----------
function brackets(t: number, b: [number, number][]) {
  let tax = 0
  for (let i = 0; i < b.length; i++) {
    const lo = b[i]![0]
    const hi = b[i + 1]?.[0] ?? Number.POSITIVE_INFINITY
    if (t > lo) tax += (Math.min(t, hi) - lo) * b[i]![1]
  }
  return tax
}

type TaxIn = {
  y: number
  st: St
  f: number
  /** Future-tax add-on to every ordinary rate this year (assumptions.futureTax). */
  shift: number
  scF: number
  n65: number
  is65: [boolean, boolean]
  tmax: number
  wages: [number, number]
  se: [number, number]
  ordinary: number
  retireBy: [number, number]
  interest: number
  divs: number
  ltcg: number
  ss: number
  /** Itemizable medical costs (out of pocket) and charitable gifts [FR-TAX-6]. */
  medical: number
  charity: number
}

/** OBBBA SALT cap written from the statute: $40,000 and $500,000 in 2025, each 101% of the prior year to 2029. */
function saltCapRef(y: number, magi: number): number {
  if (y < 2025 || y > 2029) return 10000
  const cap = Math.round(40000 * 1.01 ** (y - 2025))
  const threshold = Math.round(500000 * 1.01 ** (y - 2025))
  return Math.max(10000, cap - 0.3 * Math.max(0, magi - threshold))
}

function taxRef(t: TaxIn) {
  const raw = federalRules.params(t.y, t.f).value
  const addShift = (b: [number, number][]) => b.map(([lo, r]) => [lo, r + t.shift] as [number, number])
  const fp = { ...raw, brackets: { mfj: addShift(raw.brackets.mfj), single: addShift(raw.brackets.single) } }
  // payroll
  let pay = 0
  let halfSe = 0
  let medWages = 0
  for (const k of [0, 1] as const) {
    const w = t.wages[k]
    const se = t.se[k] * 0.9235
    pay += Math.min(w, t.tmax) * 0.062 + w * 0.0145
    const seTax = Math.max(0, Math.min(se, t.tmax - w)) * 0.124 + se * 0.029
    pay += seTax
    halfSe += seTax / 2
    medWages += w + se
  }
  pay += 0.009 * Math.max(0, medWages - (t.st === 'mfj' ? 250000 : 200000))
  const pref = t.divs + t.ltcg
  const other = t.wages[0] + t.wages[1] + t.se[0] + t.se[1] - halfSe + t.ordinary + t.interest + pref
  const [b1, b2] = t.st === 'mfj' ? [32000, 44000] : [25000, 34000]
  const pi = other + t.ss / 2
  let tss = 0
  if (t.ss > 0 && pi > b1)
    tss =
      pi <= b2
        ? Math.min(t.ss / 2, (pi - b1) / 2)
        : Math.min(0.85 * t.ss, 0.85 * (pi - b2) + Math.min(t.ss / 2, (b2 - b1) / 2))
  const agi = other + tss
  let senior = 0
  if (t.y >= 2025 && t.y <= 2028)
    senior = t.n65 * Math.max(0, 6000 - 0.06 * Math.max(0, agi - (t.st === 'mfj' ? 150000 : 75000)))
  // SC first: it starts from AGI, and its tax is itemizable as SALT.
  const sp = scRules.params(t.y, t.scF).value
  let personal = 0
  for (const k of [0, 1] as const) {
    const cap = t.is65[k] ? sp.retirementDeduction.age65 : sp.retirementDeduction.under65
    const r = Math.min(Math.max(0, t.retireBy[k]), cap)
    personal += r + (t.is65[k] ? Math.max(0, sp.age65Deduction - r) : 0)
  }
  const frac = Math.max(0, agi - sp.sciad.phaseoutStart[t.st]) / sp.sciad.phaseoutDenominator[t.st]
  const sciad = frac >= 1 ? 0 : sp.sciad.amount[t.st] - Math.floor((sp.sciad.amount[t.st] * frac) / 10) * 10
  const scTi = Math.max(0, agi - tss - 0.44 * t.ltcg - personal - sciad)
  const scTax = Math.max(
    0,
    scTi < sp.rates.bracket ? scTi * sp.rates.lowRate : scTi * sp.rates.highRate - sp.rates.highSubtract,
  )
  const std = fp.standardDeduction[t.st] + fp.additional65[t.st] * t.n65
  let itemized =
    Math.min(saltCapRef(t.y, agi), scTax) +
    Math.max(0, t.medical - 0.075 * agi) +
    Math.max(0, t.charity - (t.y >= 2026 ? 0.005 * agi : 0))
  if (t.y >= 2026) {
    const top37 = fp.brackets[t.st][fp.brackets[t.st].length - 1]![0]
    itemized -= (2 / 37) * Math.min(itemized, Math.max(0, agi - senior - top37))
  }
  const ti = Math.max(0, agi - Math.max(std, itemized) - senior)
  const prefT = Math.min(pref, ti)
  const ordT = ti - prefT
  const [z, f15] = fp.ltcg[t.st]
  let cg = 0
  for (let x = 0; x < 1; x++) {
    const a0 = Math.max(0, Math.min(ti, z) - ordT)
    const a15 = Math.max(0, Math.min(ti, f15) - Math.max(ordT, z))
    // A future-tax rate increase raises the 15% and 20% rates too.
    cg = (0.15 + t.shift) * a15 + (0.2 + t.shift) * Math.max(0, prefT - a0 - a15)
  }
  const niit = 0.038 * Math.max(0, Math.min(t.interest + pref, agi - (t.st === 'mfj' ? 250000 : 200000)))
  const fed = brackets(ordT, fp.brackets[t.st]) + cg + niit
  return { total: fed + pay + scTax, ordT, magi: agi }
}

// ---------- engine ----------
type Acc = {
  kind: string
  owner: 0 | 1
  joint: boolean
  bal: number
  basis: number
  r: number
  yieldD: number
  cashRate: number
  target: number
  inh: null | { deadline: number | null; annual: boolean; first: number; div: number; sched: string }
  employer: boolean
  hsaMed: boolean
  /** A 401(k), for the separation-at-55 exception (IRC 72(t)(2)(A)(v)). */
  plan401k: boolean
  /** A Roth's earnings (balance beyond contributions). */
  earn: number
  /** Taken over at a spouse's death. */
  took: boolean
}

export function referenceRun(file: EngineHousehold, claimStr: string): RefRow[] {
  const sc = file.scenarios[0]!
  const hh = file.household
  const asm = sc.assumptions
  const infl = asm.inflation.mean
  const growth = infl + asm.realWageGrowth
  const base = mi(hh.baseDate)
  const baseY = Math.floor(base / 12)
  // The reference covers the original household shape: Person 1 not yet claiming, Person 2 already claiming.
  const p2 = hh.people.person2
  if (p2?.ss.status !== 'claiming' || hh.people.person1.ss.status !== 'not_claiming') {
    throw new Error('the reference engine needs Person 1 not claiming and Person 2 claiming')
  }
  const p2ss = p2.ss
  const pB = hh.people.person1.birthDate
  const sB = p2.birthDate
  const ip = ssaInfo(pB)
  const is = ssaInfo(sB)
  const claim = mi(claimStr)
  const deathP = ip.attain0 + (Math.floor(asm.mortality.deathAge.person1) + 1) * 12 - 1
  const deathS = is.attain0 + (Math.floor(asm.mortality.deathAge.person2) + 1) * 12 - 1
  const endY = Math.max(ip.by, is.by) + sc.simulation.maxAge

  const earnP = new Map<number, number>()
  for (const r of hh.people.person1.earningsRecord) earnP.set(r.year, r.amount)
  for (const r of hh.people.person1.earnings) earnP.set(r.year, r.wages + r.selfEmployment * 0.9235)

  const sClaim = mi(p2ss.claimedDate)
  const sPia0 = (p2ss.currentMonthly + 0.5) / factorFor(sClaim, is.fraM, is.m70, 0)

  const presets: Record<string, [number, number]> = {
    conservative: [0.045, 0.07],
    moderate: [0.06, 0.11],
    aggressive: [0.075, 0.16],
    cash: [0.03, 0.01],
  }
  const accs: Acc[] = sc.accounts.map((a) => {
    const kind =
      a.type === 'traditional_ira' || a.type === 'traditional_401k'
        ? 'traditional'
        : a.type === 'roth_ira' || a.type === 'roth_401k'
          ? 'roth'
          : a.type === 'inherited_ira'
            ? `inherited_${a.flavor}`
            : a.type
    const mean = a.type === 'cash' ? a.rate : (a.return.mean ?? presets[a.return.preset ?? 'moderate']![0])
    const fee = a.type === 'cash' ? 0 : a.fee
    const shift = a.type === 'cash' ? 0 : asm.returns.realReturnShift
    let inh: Acc['inh'] = null
    let owner: 0 | 1 = 0
    if (a.type === 'inherited_ira') {
      owner = a.beneficiary === 'person2' ? 1 : 0
      const [dy, dm] = parts(a.decedentDeathDate)
      const dby = parts(a.decedentBirthDate)[0]
      const rbdY = dby + rmdRules.rmdAge(dby) + 1
      const after = dy > rbdY || (dy === rbdY && dm >= 4)
      const benBy = parts(owner === 1 ? sB : pB)[0]
      const benLife = rmdRules.singleLife(dy + 1 - benBy)
      const ownLife = Math.max(1, rmdRules.singleLife(dy - dby) - 1)
      const edb = a.beneficiaryClass === 'eligible_designated'
      inh = {
        deadline: edb ? null : dy + 10,
        annual: edb ? true : a.flavor === 'traditional' && after,
        first: dy + 1,
        div: after ? Math.max(benLife, ownLife) : benLife,
        sched: a.schedule ?? sc.strategy.inheritedIraSchedule[a.flavor],
      }
    } else if ('owner' in a) owner = a.owner === 'person2' ? 1 : 0
    return {
      kind,
      owner,
      joint: 'owner' in a && a.owner === 'joint',
      bal: a.balance,
      basis: a.type === 'taxable' ? (a.costBasis ?? a.balance) : 0,
      r: mean + shift - fee,
      yieldD: a.type === 'taxable' ? a.dividendYield : 0,
      cashRate: a.type === 'cash' ? a.rate : 0,
      target: a.type === 'cash' ? a.targetMonths : 0,
      inh,
      employer: a.type === 'traditional_401k' && a.currentEmployer,
      hsaMed: a.type === 'hsa' && a.payMedicalFirst,
      plan401k: a.type === 'traditional_401k' || a.type === 'roth_401k',
      earn: a.type === 'roth_ira' || a.type === 'roth_401k' ? a.balance - Math.min(a.balance, a.basis ?? a.balance) : 0,
      took: false,
    }
  })
  // The year each adult leaves work: the planned retirement, else (with no pay) the last year with earnings.
  const leftWork = (key: 'person1' | 'person2'): number | null => {
    const w = sc.work[key]
    if (w.retireAt) return parts(w.retireAt)[0]
    if (w.salary > 0) return null
    const person = hh.people[key]!
    const years = [
      ...person.earningsRecord.filter((r) => r.amount > 0).map((r) => r.year),
      ...person.earnings.filter((r) => r.wages + r.selfEmployment > 0).map((r) => r.year),
    ]
    return years.length > 0 ? Math.max(...years) : null
  }
  const leftP = leftWork('person1')
  const leftS = leftWork('person2')

  const magi = new Map<number, number>(Object.entries(hh.priorMagi).map(([k, v]) => [Number(k), v]))
  const tf = sc.trustFund
  const steps = (tf.preset === 'custom' ? tf.steps : ssaRules.trusteesPreset(tf.preset)).map(
    (s) => [mi(s.effective), s.payablePercent / 100] as const,
  )
  const hcut = (m: number) => {
    let f = 1
    for (const [from, v] of [...steps].sort((a, b) => a[0] - b[0])) if (m >= from) f = v
    return f
  }
  const cola = (py: number, inflArr: (y: number) => number) => ssaRules.cola(py) ?? Math.max(0, inflArr(py - 1))
  const inflAt = () => infl

  const rows: RefRow[] = []
  let P = 1
  let colaIdx = 1
  let withheld = 0
  for (let y = baseY; y <= endY; y++) {
    const m0 = y * 12
    if (deathP < m0 && deathS < m0) break
    if (y > baseY) colaIdx *= 1 + cola(y, inflAt)
    const st: St = deathP >= m0 && deathS >= m0 ? 'mfj' : 'single'
    const yi = y - baseY
    const med = P * (1 + sc.healthcare.medicalInflationSpread) ** yi
    // Future tax: brackets index at inflation less the gap after the table year, and rates rise from fromYear.
    const ft = asm.futureTax
    const f =
      (P * (1 + infl) ** (baseY - federalRules.latestYear)) /
      (1 + ft.indexingGap) ** Math.max(0, y - federalRules.latestYear)
    const shift = y >= ft.fromYear ? ft.rateIncrease : 0
    const scF = P * (1 + infl) ** (baseY - scRules.latestYear)
    const mF = P * (1 + infl) ** (baseY - medicareRules.latestYear)
    const mPrem = med * (1 + infl + sc.healthcare.medicalInflationSpread) ** (baseY - medicareRules.latestYear)
    const mp = medicareRules.params(y, mF, mPrem).value
    const startBal = accs.map((a) => a.bal)

    // SS for the year
    const { pia: basePiaP, elig } = basePiaRef(pB, earnP, y - 1, growth)
    let piaP = basePiaP
    for (let t = elig + 1; t <= y; t++) piaP = dime(piaP * (1 + cola(t, inflAt)))
    const piaS = sPia0 * colaIdx
    const ownS = Math.floor(p2ss.currentMonthly * colaIdx)
    const nSp = Math.max(0, is.fraM - claim)
    const exc =
      Math.max(0, 0.5 * piaP - piaS) * (1 - (Math.min(36, nSp) * 25) / 3600 - (Math.max(0, nSp - 36) * 5) / 1200)
    // Person 1's spousal excess on Person 2's record, once both have filed (Person 2 claimed in the past).
    const nSpP = Math.max(0, ip.fraM - Math.max(claim, sClaim))
    const excP =
      Math.max(0, 0.5 * piaS - piaP) * (1 - (Math.min(36, nSpP) * 25) / 3600 - (Math.max(0, nSpP - 36) * 5) / 1200)
    const survRed = (start: number, info: ReturnType<typeof ssaInfo>) => {
      const e = info.sfraM - start
      if (e <= 0) return 0
      const span = info.sfra - 720
      return (0.285 * Math.min(e, span)) / span
    }
    const surv = (
      pia: number,
      info: ReturnType<typeof ssaInfo>,
      dclaim: number | null,
      death: number,
      sInfo: ReturnType<typeof ssaInfo>,
      start: number,
    ) => {
      let b: number
      if (dclaim !== null && dclaim <= death) b = pia * factorFor(dclaim, info.fraM, info.m70, 0)
      else if (death > info.fraM) b = pia * factorFor(death, info.fraM, info.m70, 0)
      else b = pia
      const early = dclaim !== null && dclaim <= death && b < pia
      const red = Math.max(b, pia) * (1 - survRed(start, sInfo))
      return early ? Math.min(red, Math.max(b, 0.825 * pia)) : Math.min(red, b)
    }
    const sOfP = surv(piaP, ip, claim, deathP, is, deathP + 1)
    const sOfS = surv(piaS, is, sClaim, deathS, ip, Math.max(deathS + 1, claim))
    const mP: number[] = []
    const mS: number[] = []
    const mX: number[] = []
    const mXP: number[] = []
    for (let k = 0; k < 12; k++) {
      const m = m0 + k
      let a = 0
      let xp = 0
      if (m <= deathP && m >= claim) {
        if (m <= deathS && m >= sClaim) xp = Math.floor(excP)
        a = Math.floor(
          piaP * (m >= ip.fraM ? factorFor(claim, ip.fraM, ip.m70, withheld) : factorFor(claim, ip.fraM, ip.m70, 0)) +
            1e-9,
        )
        if (m > deathS) a = Math.max(a, Math.floor(sOfS))
      }
      let b = 0
      let x = 0
      if (m <= deathS && m >= sClaim) {
        b = ownS
        if (m <= deathP && m >= claim) x = Math.floor(exc)
        if (m > deathP) b = Math.max(b, Math.floor(sOfP))
      }
      mP.push(a)
      mS.push(b)
      mX.push(x)
      mXP.push(xp)
    }
    const earnRow = (rowsE: { year: number; wages: number; selfEmployment: number }[], death: number) => {
      const r = rowsE.find((e) => e.year === y)
      if (!r) return [0, 0] as const
      const months = death < m0 + 11 ? Math.max(0, Math.min(12, death - m0 + 1)) : 12
      return [(r.wages * months) / 12, (r.selfEmployment * months) / 12] as const
    }
    const [wP, seP] = earnRow(hh.people.person1.earnings, deathP)
    const [wS, seS] = earnRow(p2.earnings, deathS)
    const lim = ssaRules.earningsTest(y, P * (1 + infl) ** (baseY - ssaRules.latestEarningsTestYear)).value
    const etest = (amts: number[], extra: number[] | null, fraM: number, earn: number) => {
      if (Math.floor(fraM / 12) < y || earn <= 0) return 0
      const ent: number[] = []
      for (let k = 0; k < 12; k++) if (amts[k]! > 0 && m0 + k < fraM) ent.push(k)
      if (ent.length === 0) return 0
      const avg = ent.reduce((s, k) => s + amts[k]! + (extra ? extra[k]! : 0), 0) / ent.length
      const fraYear = Math.floor(fraM / 12) === y
      const before = fraYear ? (earn * Math.max(0, Math.min(12, fraM - m0))) / 12 : earn
      const w = fraYear ? Math.max(0, before - lim.fraYear) / 3 : Math.max(0, earn - lim.underFra) / 2
      const n = Math.min(ent.length, Math.max(0, Math.ceil(w / avg - 1e-9)))
      for (let j = 0; j < n; j++) {
        amts[ent[j]!] = 0
        if (extra) extra[ent[j]!] = 0
      }
      return n
    }
    withheld += etest(mP, mX, ip.fraM, wP + seP * 0.9235)
    etest(mS, mXP, is.fraM, wS + seS * 0.9235)
    let ssP = 0
    let ssS = 0
    for (let k = 0; k < 12; k++) {
      ssP += (mP[k]! + mXP[k]!) * hcut(m0 + k)
      ssS += (mS[k]! + mX[k]!) * hcut(m0 + k)
    }

    // income streams
    let ordOther = 0
    let freeOther = 0
    for (const s of sc.income.streams) {
      if (!s.included) continue
      const od = s.owner === 'person1' ? deathP : s.owner === 'person2' ? deathS : Number.POSITIVE_INFINITY
      let end = s.end ? mi(s.end) : Number.POSITIVE_INFINITY
      if (od <= m0 + 11) end = Math.min(end, od)
      const months = Math.max(0, Math.min(end, m0 + 11) - Math.max(mi(s.start), m0) + 1)
      const idx =
        s.indexing === 'inflation'
          ? P
          : s.indexing === 'medical'
            ? med
            : s.indexing === 'none'
              ? 1
              : (1 + s.indexing) ** yi
      const v = (s.annual * idx * months) / 12
      if (s.tax === 'ordinary') ordOther += v
      else freeOther += v
    }
    let divs = 0
    let interest = 0
    for (const a of accs) {
      if (a.kind === 'taxable') divs += a.bal * a.yieldD
      if (a.kind === 'cash') interest += a.bal * a.cashRate
    }
    // required distributions
    let req = 0
    const reqOrd: [number, number] = [0, 0]
    for (const a of accs) {
      if (a.bal <= 0) continue
      let amt = 0
      if (a.kind === 'traditional') {
        const by = parts(a.owner === 0 ? pB : sB)[0]
        const w = a.owner === 0 ? wP : wS
        if (!(a.employer && w > 0) && y >= by + rmdRules.rmdAge(by)) amt = a.bal / rmdRules.uniformDivisor(y - by)
      } else if (a.inh) {
        const h = a.inh
        let reqd = 0
        if (h.deadline !== null && y >= h.deadline) reqd = a.bal
        else if (h.annual && y >= h.first) {
          const d = h.div - (y - h.first)
          reqd = d <= 1 ? a.bal : a.bal / d
        }
        amt = h.sched === 'even' && h.deadline !== null ? Math.max(reqd, a.bal / Math.max(1, h.deadline - y + 1)) : reqd
        amt = Math.min(amt, a.bal)
      }
      if (amt <= 0) continue
      a.bal -= amt
      req += amt
      if (a.kind === 'traditional' || a.kind === 'inherited_traditional') reqOrd[a.owner] += amt
    }
    // healthcare
    const lb = magi.get(y - 2) ?? 0
    let tier = 0
    for (const t of mp.thresholds[st]) if (lb > t) tier++
    let health = 0
    let hsaQ = 0
    const people = [
      { info: ip, death: deathP, pre: sc.healthcare.pre65.person1 },
      { info: is, death: deathS, pre: sc.healthcare.pre65.person2 },
    ]
    for (const p of people) {
      const alive = Math.max(0, Math.min(12, p.death - m0 + 1))
      if (alive === 0) continue
      const last = m0 + alive - 1
      const pre = Math.max(0, Math.min(last, p.info.med - 1) - m0 + 1)
      const cobraStart = p.pre.start ? mi(p.pre.start) : base
      const cobra = Math.max(0, Math.min(last, p.info.med - 1) - Math.max(m0, cobraStart) + 1)
      const medM = alive - pre
      const partBD = medM * (mp.partBMonthlyTotal[tier]! + mp.partDBaseMonthly + mp.partDMonthlyAdd[tier]!)
      const oop = ((pre / 12) * p.pre.outOfPocket + (medM / 12) * sc.healthcare.medicare.outOfPocket) * med
      health +=
        cobra * p.pre.cobraMonthly * med + partBD + (medM / 12) * sc.healthcare.medicare.medigapAnnual * med + oop
      hsaQ += partBD + oop
    }
    let hsaUsed = 0
    for (const a of accs) {
      if (a.kind !== 'hsa' || !a.hsaMed) continue
      const t = Math.min(a.bal, hsaQ - hsaUsed)
      if (t <= 0) continue
      a.bal -= t
      hsaUsed += t
    }
    // expenses
    const first = Math.min(deathP, deathS)
    const survFrom = first <= m0 + 11 ? first + 1 : null
    let exp = 0
    let charity = 0
    let medicalItems = 0
    const tagged = [
      ...sc.expenses.items.map((e) => ({ e, scale: asm.expenseScale })),
      ...sc.expenses.discretionary.map((e) => ({ e, scale: asm.discretionaryScale })),
    ]
    for (const { e, scale } of tagged) {
      if (!e.included) continue
      const before = exp
      const idx =
        (e.indexing === 'inflation'
          ? P
          : e.indexing === 'medical'
            ? med
            : e.indexing === 'none'
              ? 1
              : (1 + e.indexing) ** yi) * scale
      const s = mi(e.start)
      if (e.oneTime) {
        if (Math.floor(s / 12) === y)
          exp += e.annual * idx * (e.perPerson && survFrom !== null && s >= survFrom ? sc.expenses.survivorFraction : 1)
      } else {
        for (let k = 0; k < 12; k++) {
          const m = m0 + k
          if (m < s || (e.end && m > mi(e.end))) continue
          const sf = e.perPerson && survFrom !== null && m >= survFrom ? sc.expenses.survivorFraction : 1
          exp += (e.annual * idx * sf) / 12
        }
      }
      if (e.deductible === 'charity') charity += exp - before
      else if (e.deductible === 'medical') medicalItems += exp - before
    }
    const spending = exp + health - hsaUsed

    const n65 = (deathP >= m0 && y - ip.tby >= 65 ? 1 : 0) + (deathS >= m0 && y - is.tby >= 65 ? 1 : 0)
    const tmax = maxOf(y, growth)
    const taxFor = (ordBy: [number, number], ltcg: number, pen: number) => {
      const r = taxRef({
        y,
        st,
        f,
        shift,
        scF,
        n65,
        is65: [y - ip.tby >= 65, y - is.tby >= 65],
        tmax,
        wages: [wP, wS],
        se: [seP, seS],
        ordinary: reqOrd[0] + reqOrd[1] + ordOther + ordBy[0] + ordBy[1],
        retireBy: [reqOrd[0] + ordBy[0], reqOrd[1] + ordBy[1]],
        interest,
        divs,
        ltcg,
        ss: ssP + ssS,
        medical: health - hsaUsed + medicalItems,
        charity,
      })
      return { ...r, total: r.total + pen }
    }

    // withdrawals: allocation of a gross amount by strategy, solved by bisection
    const strat = sc.strategy
    const reserveOf = (a: Acc) => (a.kind === 'cash' ? (a.target * spending) / 12 : 0)
    const fp = federalRules.params(y, f).value
    const bTop = (() => {
      const b = fp.brackets[st]
      const i = b.findIndex(([, r]) => r === strat.targetBracket)
      return b[i + 1]?.[0] ?? Number.POSITIVE_INFINITY
    })()
    const near = (deathP >= m0 && y - ip.by >= 63) || (deathS >= m0 && y - is.by >= 63)
    const cap = near && strat.irmaaCapTier < 5 ? mp.thresholds[st][strat.irmaaCapTier]! : Number.POSITIVE_INFINITY
    // IRC 72(t): 10% on a traditional withdrawal, or a Roth's earnings, before 59½ (age at year end), unless
    // inherited, taken over at a death, or from a 401(k) after leaving work in or after the year of 55.
    const earlyRate = (a: Acc) => {
      if ((a.kind !== 'traditional' && a.kind !== 'roth') || a.took) return 0
      const by = a.owner === 0 ? ip.by : is.by
      if (y - by >= 59.5) return 0
      const left = a.owner === 0 ? leftP : leftS
      if (a.plan401k && left !== null && left <= y && left - by >= 55) return 0
      return 0.1
    }
    const rothTaxed = (a: Acc) => a.kind === 'roth' && !a.took && y - (a.owner === 0 ? ip.by : is.by) < 59.5
    const pens = accs.map((a) =>
      a.kind === 'hsa' ? (y - (a.owner === 0 ? ip.by : is.by) < 65 ? 0.2 : 0) : earlyRate(a),
    )
    // What comes out without the additional tax: everything when there's none, else a Roth's contributions.
    const freeOf = (a: Acc, i: number) =>
      pens[i]! <= 0
        ? Number.POSITIVE_INFINITY
        : a.kind === 'roth'
          ? Math.max(0, a.bal - (rothTaxed(a) ? a.earn : 0))
          : 0
    const draw = (w: number[], kinds: string[], amt: number, useRes: boolean, freeOnly = false) => {
      let left = amt
      for (let pass = 0; pass < (freeOnly ? 1 : 2); pass++)
        for (const k of kinds)
          accs.forEach((a, i) => {
            if (a.kind !== k || left <= 0) return
            if (pass === 1 && pens[i]! <= 0) return
            let c = a.bal - (k === 'cash' && !useRes ? reserveOf(a) : 0) - w[i]!
            if (pass === 0) c = Math.min(c, freeOf(a, i) - w[i]!)
            if (c <= 0) return
            const t = Math.min(c, left)
            w[i]! += t
            left -= t
          })
      return left
    }
    /** The ordinary income by person, long-term gain and additional tax of withdrawals `w`. */
    const partsOf = (w: number[]) => {
      const ord: [number, number] = [0, 0]
      let lt = 0
      let pen = 0
      accs.forEach((a, i) => {
        const x = w[i]!
        if (a.kind === 'traditional' || a.kind === 'inherited_traditional') {
          ord[a.owner] += x
          pen += pens[i]! * x
        } else if (a.kind === 'roth' && rothTaxed(a)) {
          const earned = Math.max(0, x - Math.max(0, a.bal - a.earn))
          ord[a.owner] += earned
          pen += pens[i]! * earned
        } else if (a.kind === 'taxable' && a.bal > 0) lt += x * Math.max(0, 1 - a.basis / a.bal)
        else if (a.kind === 'hsa') {
          ord[a.owner] += x
          pen += pens[i]! * x
        }
      })
      return { ord, lt, pen }
    }
    const evalW = (w: number[]) => {
      const { ord, lt, pen } = partsOf(w)
      return taxFor(ord, lt, pen)
    }
    const TR = ['inherited_traditional', 'traditional']
    let room = 0
    if (strat.withdrawal === 'bracket_fill') {
      const okT = (t: number) => {
        const w = accs.map(() => 0)
        draw(w, TR, t, false, true)
        const r = evalW(w)
        // MAGI stays under the IRMAA cap (a cliff), not within $0.50 of it.
        return r.ordT <= bTop + 0.5 && r.magi <= cap - 0.5
      }
      const maxT = accs.filter((a, i) => TR.includes(a.kind) && pens[i]! <= 0).reduce((s, a) => s + a.bal, 0)
      if (okT(maxT)) room = maxT
      else if (okT(0)) {
        let lo = 0
        let hi = maxT
        while (hi - lo > 1) {
          const mid = (lo + hi) / 2
          if (okT(mid)) lo = mid
          else hi = mid
        }
        room = lo
      }
    }
    const alloc = (g: number) => {
      const w = accs.map(() => 0)
      if (g <= 0) return w
      const conv = ['cash', 'taxable', 'inherited_traditional', 'traditional', 'inherited_roth', 'roth', 'hsa']
      if (strat.withdrawal === 'bracket_fill') {
        const t = Math.min(room, g)
        let left = g - (t - draw(w, TR, t, false, true))
        left = draw(
          w,
          ['cash', 'taxable', 'inherited_roth', 'roth', 'inherited_traditional', 'traditional', 'hsa'],
          left,
          false,
        )
        draw(w, ['cash'], left, true)
      } else if (strat.withdrawal === 'proportional') {
        const tot = accs.reduce((s, a) => s + Math.max(0, a.bal), 0)
        accs.forEach((a, i) => {
          w[i] = tot > 0 ? Math.max(0, a.bal) * Math.min(1, g / tot) : 0
        })
      } else {
        const order =
          strat.withdrawal === 'custom'
            ? [...strat.customOrder, ...conv.filter((k) => !(strat.customOrder as string[]).includes(k))]
            : conv
        draw(w, ['cash'], draw(w, order, g, false), true)
      }
      return w
    }
    const inflow = ssP + ssS + wP + seP + wS + seS + ordOther + freeOther + req
    const netOf = (g: number) => {
      const w = alloc(g)
      const t = evalW(w)
      return { w, t, net: inflow + w.reduce((s, v) => s + v, 0) - t.total }
    }
    let res = netOf(0)
    let shortfall = 0
    let surplus = 0
    if (res.net >= spending) surplus = res.net - spending
    else {
      const maxG = accs.reduce((s, a) => s + Math.max(0, a.bal), 0)
      const top = netOf(maxG)
      if (top.net <= spending) {
        res = top
        shortfall = spending - top.net
      } else {
        let lo = 0
        let hi = maxG
        res = top
        for (let it = 0; it < 200 && hi - lo > 0.001; it++) {
          const mid = (lo + hi) / 2
          const r = netOf(mid)
          if (r.net >= spending) {
            hi = mid
            res = r
            if (r.net - spending < 0.5) break
          } else lo = mid
        }
        surplus = res.net - spending
      }
    }
    // The withdrawals' income, taken before they leave the balances (a taxable sale's gain depends on them).
    const afterW = partsOf(res.w)
    accs.forEach((a, i) => {
      const x = res.w[i]!
      if (x <= 0) return
      if (a.kind === 'taxable' && a.bal > 0) a.basis -= a.basis * (Math.min(x, a.bal) / a.bal)
      if (a.kind === 'roth') a.earn -= Math.max(0, Math.min(x, a.bal) - Math.max(0, a.bal - Math.max(0, a.earn)))
      a.bal -= x
    })
    if (surplus > 0) {
      let left = surplus
      const cash = accs.find((a) => a.kind === 'cash')
      if (cash) {
        const add = Math.min(left, Math.max(0, (cash.target * spending) / 12 - cash.bal))
        cash.bal += add
        left -= add
      }
      const tx = accs.find((a) => a.kind === 'taxable')
      if (tx) {
        tx.bal += left
        tx.basis += left
      } else if (cash) cash.bal += left
    }
    // Roth conversions [FR-WD-4]: after the year's withdrawals and its surplus are
    // in the accounts (so the surplus can pay the tax), each living owner's traditional money goes to their
    // Roth up to the top of the chosen bracket and under the IRMAA cap. The tax is paid from cash above its reserve,
    // then taxable shares (whose gain is taxed too), then the reserve; the conversion shrinks if they can't pay it.
    let convTax = 0
    const rc = sc.strategy.rothConversions
    const convEnd =
      rc.until === 'claim'
        ? Math.floor(claim / 12) - 1
        : rc.until === 'rmd'
          ? ip.by + rmdRules.rmdAge(ip.by) - 1
          : rc.until
    if (rc.enabled && y >= (rc.startYear ?? baseY) && y <= convEnd) {
      const b = fp.brackets[st]
      const top = b[b.findIndex(([, r]) => r === rc.upToBracket) + 1]?.[0] ?? Number.POSITIVE_INFINITY
      const capC = near && rc.irmaaCapTier < 5 ? mp.thresholds[st][rc.irmaaCapTier]! : Number.POSITIVE_INFINITY
      for (const owner of [0, 1] as const) {
        if ((owner === 0 ? deathP : deathS) < m0) continue
        const trads = accs.filter((a) => a.kind === 'traditional' && a.owner === owner && a.bal > 0)
        const roth = accs.find((a) => a.kind === 'roth' && a.owner === owner)
        const available = trads.reduce((t, a) => t + a.bal, 0)
        if (!roth || available <= 0) continue
        const at = (x: number, gain: number) => {
          const ord: [number, number] = [afterW.ord[0], afterW.ord[1]]
          ord[owner] += x
          return taxFor(ord, afterW.lt + gain, afterW.pen)
        }
        const before = at(0, 0).total
        const over = (x: number) => {
          const r = at(x, 0)
          return Math.max(r.ordT - top, r.magi - (capC - 1))
        }
        let x = 0
        if (over(0) <= 0.5) {
          if (over(available) <= 0.5) x = available
          else {
            let lo = 0
            let hi = available
            while (hi - lo > 1) {
              const mid = (lo + hi) / 2
              if (over(mid) <= 0.5) lo = mid
              else hi = mid
            }
            x = lo
          }
        }
        if (x <= 1) continue
        const cash = accs.find((a) => a.kind === 'cash')
        const tx = accs.find((a) => a.kind === 'taxable')
        const free = cash ? Math.max(0, cash.bal - (cash.target * spending) / 12) : 0
        const reserve = (cash?.bal ?? 0) - free
        const txBal = tx?.bal ?? 0
        const gainFrac = tx && txBal > 0 ? Math.max(0, 1 - tx.basis / txBal) : 0
        // The tax T solves T = tax(gain of the shares sold to pay T), by iteration.
        const fund = (amt: number) => {
          const sold = (t: number) => Math.min(txBal, Math.max(0, t - free))
          let t = at(amt, 0).total - before
          for (let k = 0; k < 50; k++) {
            const next = at(amt, gainFrac * sold(t)).total - before
            const done = Math.abs(next - t) < 0.01
            t = next
            if (done) break
          }
          return { t, sold: sold(t) }
        }
        const can = free + txBal + reserve
        // The most whose tax can be paid, to $1.
        let f = fund(x)
        if (f.t > can + 0.01) {
          let lo = 0
          let hi = x
          while (hi - lo > 1) {
            const mid = (lo + hi) / 2
            if (fund(mid).t <= can + 0.01) lo = mid
            else hi = mid
          }
          x = lo
          f = fund(x)
        }
        if (x <= 1 || f.t > can + 0.01) continue
        afterW.ord[owner] += x
        let left = x
        for (const a of trads) {
          const take = Math.min(a.bal, left)
          a.bal -= take
          left -= take
        }
        // A conversion is a contribution to the Roth, not earnings.
        roth.bal += x
        convTax += f.t
        const fromCash = Math.min(f.t, free) + Math.min(reserve, Math.max(0, f.t - Math.min(f.t, free) - f.sold))
        if (cash && fromCash > 0) cash.bal -= Math.min(cash.bal, fromCash)
        if (tx && f.sold > 0) {
          const sold = Math.min(f.sold, tx.bal)
          afterW.lt += gainFrac * sold
          tx.basis -= tx.basis * (sold / tx.bal)
          tx.bal -= sold
        }
      }
    }
    const yearTax =
      convTax > 0 ? { total: res.t.total + convTax, magi: taxFor(afterW.ord, afterW.lt, afterW.pen).magi } : res.t
    magi.set(y, yearTax.magi)
    accs.forEach((a, i) => {
      const flow = a.bal - startBal[i]!
      if (a.kind === 'taxable') a.basis += startBal[i]! * a.yieldD
      const before = a.bal
      a.bal = Math.max(0, startBal[i]! * (1 + a.r) + flow * Math.sqrt(Math.max(0, 1 + a.r)))
      if (a.kind === 'roth') a.earn += a.bal - before
    })
    for (const [idx, d] of [deathP, deathS].entries()) {
      const other = idx === 0 ? deathS : deathP
      if (d < m0 || d > m0 + 11 || other <= d) continue
      for (const a of accs)
        if (a.owner === idx && !a.joint) {
          a.owner = idx === 0 ? 1 : 0
          if (a.kind === 'traditional' || a.kind === 'roth') a.took = true
        }
    }
    rows.push({
      year: y,
      ss: [ssP, ssS],
      totalTax: yearTax.total,
      drawn: res.w.reduce((s, v) => s + v, 0),
      required: req + hsaUsed,
      liquid: accs.reduce((s, a) => s + a.bal, 0),
      shortfall,
    })
    P *= 1 + infl
  }
  return rows
}
