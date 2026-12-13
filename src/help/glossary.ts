// The glossary [FR-HLP-9]: short definitions for the terms marked where they appear (hover shows the definition; the
// term links to the glossary). Ids are the terms slugified; the help Markdown marks a term as [[term]].

export interface GlossaryTerm {
  id: string
  term: string
  definition: string
}

const terms: Omit<GlossaryTerm, 'id'>[] = [
  {
    term: 'AIME',
    definition:
      'Average indexed monthly earnings: your 35 highest years of earnings, adjusted for wage growth, per month. It sets your PIA.',
  },
  {
    term: 'PIA',
    definition:
      'Primary insurance amount: your Social Security benefit if you claim at full retirement age. Claiming earlier lowers it; later raises it.',
  },
  {
    term: 'FRA',
    definition:
      'Full retirement age: the age your full Social Security benefit (the PIA) is paid, 67 for anyone born in 1960 or later.',
  },
  {
    term: 'RMD',
    definition:
      'Required minimum distribution: what the IRS requires you to take out of traditional retirement accounts each year from age 73 or 75.',
  },
  {
    term: 'IRMAA',
    definition:
      'Income-related monthly adjustment amount: a Medicare premium surcharge when income two years earlier is above a threshold.',
  },
  {
    term: 'MAGI',
    definition:
      'Modified adjusted gross income: adjusted gross income with some items added back. IRMAA, Roth IRA limits and other rules use it.',
  },
  {
    term: 'Sinking fund',
    definition:
      'Money set aside a little each month for an expense that comes less often, such as insurance or car repairs.',
  },
  {
    term: 'Role',
    definition:
      'What an account is for, such as checking, a 401(k), groceries or a mortgage. Budgets, reports and the plan read roles, not names.',
  },
  {
    term: 'Planning group',
    definition:
      'The kind of spending a role belongs to (needs, wants, housing, healthcare, giving, taxes, interest), which sets how it grows in the plan.',
  },
  {
    term: 'Pension choice',
    definition:
      'A choice a pension offers before payments start: a lump sum (rolled into a traditional IRA), single life, or joint and survivor at a percentage. The Console compares the options and recommends one.',
  },
  {
    term: 'Spending change',
    definition:
      'A dated change to the budget’s spending in a scenario, for a planning group or one budget account: an amount a year, or a percent such as −100% when childcare ends.',
  },
  {
    term: 'Needs',
    definition:
      'Spending you would pay in any case: food, utilities, insurance, transportation. The Spending on needs lever scales it. For goals, the word is must-have.',
  },
  {
    term: 'Wants',
    definition:
      'Spending you could trim: travel, dining out, hobbies. The Spending on wants lever scales it. For goals, the word is nice-to-have.',
  },
  {
    term: 'Override',
    definition:
      'A figure one scenario uses instead of the ledger’s, such as a different starting balance. It shows as “Overridden in this scenario”, and Use the ledger’s removes it.',
  },
  {
    term: 'Planned account',
    definition:
      'An account the plan needs that doesn’t exist yet, such as a future employer’s 401(k). It lives in the plan only until the real account is opened.',
  },
  { term: 'Nondiscretionary', definition: 'Now called needs.' },
  { term: 'Discretionary', definition: 'Now called wants.' },
  { term: 'Investment accounts', definition: 'Now called accounts in the plan (Setup).' },
  { term: 'Income stream', definition: 'Now called other income.' },
  {
    term: 'Double-entry',
    definition:
      'Every transaction moves money from one account to another, so the amounts always balance: what leaves one account arrives in another.',
  },
  { term: 'Net worth', definition: 'What you own (assets) minus what you owe (liabilities).' },
  {
    term: 'Balance check',
    definition: 'A statement balance entered for an account on a date, to confirm the register agrees with the bank.',
  },
  {
    term: 'Revaluation',
    definition:
      'An entry that changes an investment’s or a home’s value to its current market value, against Net Worth.',
  },
  {
    term: 'Hand-off year',
    definition:
      'The year the first adult retires: partly worked, partly retired. Building Years › Results ends with it and Retiring Years › Results starts with it.',
  },
  {
    term: 'Retirement readiness',
    definition:
      'Liquid savings as a share of what retirement needs when it starts: each retired year’s spending and taxes, less Social Security and other income, discounted. 100% means covered.',
  },
  {
    term: 'Waterfall',
    definition:
      'The order a working year’s surplus is saved in: the employer match first, then the emergency fund, debts, retirement and goals.',
  },
  {
    term: 'Reserve',
    definition:
      'Money set aside for a goal in its funding account. The plan keeps it for the goal and spends it when the goal falls due.',
  },
  { term: 'Must-have', definition: 'A goal the plan has to pay. A path that can’t pay one counts as a failure.' },
  {
    term: 'Nice-to-have',
    definition: 'A goal reported on its own: the chance it’s paid in full. It doesn’t count toward success.',
  },
  {
    term: 'Success probability',
    definition: 'The share of simulated futures in which savings last and every must-have goal is paid.',
  },
  {
    term: 'Percentile',
    definition:
      'Where an outcome ranks among the simulated futures: the 10th percentile is worse than 90% of them, the median (50th) is the middle.',
  },
  {
    term: 'Monte Carlo',
    definition:
      'Running the plan through thousands of possible futures, each with its own returns, inflation and lifespans, to see the range of outcomes.',
  },
  {
    term: 'Real dollars',
    definition: 'Amounts in today’s dollars, with inflation taken out, so years can be compared.',
  },
  { term: 'Nominal dollars', definition: 'Amounts as they will actually be in each year, inflation included.' },
  {
    term: 'Roth conversion',
    definition:
      'Moving money from a traditional IRA or 401(k) to a Roth account, paying income tax on it now so later withdrawals are tax-free.',
  },
  {
    term: 'Catch-up contribution',
    definition: 'Extra 401(k) or IRA contributions allowed from age 50 (and more at 60 to 63).',
  },
  {
    term: 'Safe harbor',
    definition:
      'Estimated tax payments large enough (based on last year’s tax) that the IRS charges no underpayment penalty.',
  },
  {
    term: '529 plan',
    definition:
      'An education savings account: it grows tax-free and pays college and K–12 tuition tax-free; South Carolina deducts contributions.',
  },
  {
    term: 'Deferred annuity',
    definition:
      'An insurance contract bought with after-tax money that grows tax-deferred until you withdraw or annuitize it. Withdrawals are taxed gains first.',
  },
  {
    term: 'Annuitize',
    definition:
      'To turn an account’s money into an annuity: a monthly payment for life (or a set time) in exchange for the balance.',
  },
  {
    term: 'Exclusion ratio',
    definition:
      'The tax-free share of each payment from an annuity bought with after-tax money, until the investment in the contract is recovered (IRS Pub. 939).',
  },
  {
    term: 'Lease',
    definition:
      'For a file shared between two computers, the record in the file of which computer is editing it. The other computer follows it read-only until the lease is handed over or stops being refreshed.',
  },
  {
    term: 'Conflict copy',
    definition:
      'A second copy of a file that a sync service such as OneDrive keeps when two computers changed the file at the same time. ProvisionLens warns of one but doesn’t merge it.',
  },
  {
    term: 'Investment in the contract',
    definition:
      'What was paid into an annuity with after-tax money, less tax-free amounts already received: the part of it that comes back untaxed.',
  },
  {
    term: 'HSA',
    definition:
      'Health savings account: deductible contributions, tax-free growth and tax-free withdrawals for medical costs, with a high-deductible health plan.',
  },
  {
    term: 'Earnings record',
    definition:
      'Your earnings taxed for Social Security each year, from your SSA statement. Your benefit is figured from it.',
  },
  {
    term: 'Base date',
    definition: 'The month the plan starts from: usually next January, so next year’s budget is the plan’s first year.',
  },
  {
    term: 'Scenario',
    definition: 'One version of the plan. Scenarios let you compare choices, such as retiring at 62 or 65.',
  },
  { term: 'What-if', definition: 'A lever change in the Console that isn’t saved to the scenario until you apply it.' },
]

const slug = (s: string) =>
  s
    .toLowerCase()
    .replace(/[’']/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')

export const GLOSSARY: readonly GlossaryTerm[] = terms.map((t) => ({ ...t, id: slug(t.term) }))
export const glossaryTerm = (id: string): GlossaryTerm | undefined => GLOSSARY.find((t) => t.id === id)
