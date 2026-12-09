// Home and inherited real estate [FR-ACC-7, FR-INH-7]. A property appreciates on its own random draw, may be sold
// on a planned date or as a backstop when liquid savings fall below a floor, and produces carrying costs and
// optional rent. Sales happen at the start of the year: the gain over basis (after the §121 exclusion for a primary
// residence, IRC 121; $500k MFJ / $250k single) is a long-term capital gain, and net proceeds go to the taxable
// account after paying off any mortgage. With a replacement cost (downsizing), the property continues as the cheaper
// home, with no new mortgage and its own (reduced) carrying costs.

import type { LoanYear } from '../building/loans.ts'
import type { PurchasePlan } from '../goals/kinds/house.ts'
import type { FilingStatus } from '../rules/tables.ts'
import type { EngineMortgage } from './mortgage.ts'

export type SaleMode = 'none' | 'planned' | 'backstop'

export type EngineProperty = {
  label: string
  primaryResidence: boolean
  /** The home's mortgage (paid off from the sale proceeds), or null. */
  mortgage: EngineMortgage | null
  /**
   * The mortgage's yearly payments, interest and year-end balance when it has extra principal, lump sums or
   * refinances (FR-GOAL-6), in place of the level-payment closed form; the year before the base year holds the
   * starting balance.
   */
  mortgageYears?: Map<number, LoanYear>
  /** Value on the base date (base-date dollars); for inherited property, its value when received. */
  value: number
  /** Cost basis (home only; inherited property is stepped up on receipt). */
  basis: number
  mean: number
  sd: number
  /** Annual carrying costs and rent in base-date dollars, inflation-indexed. */
  carrying: number
  /** Carrying costs after downsizing to the replacement home. */
  carryingReplacement: number
  /** Property tax within the carrying costs (itemizable as SALT), before and after downsizing [FR-TAX-6]. */
  propertyTax: number
  propertyTaxReplacement: number
  rent: number
  /**
   * Other real estate [P15.5]: its rent is taxed less its carrying costs, floored at zero (no depreciation and no
   * passive loss, Q21); inherited real estate's rent is taxed whole, as before.
   */
  rentNet?: boolean
  /** The account (index) a sale's proceeds go to; the first taxable account otherwise. */
  proceedsTo?: number
  sale: { mode: SaleMode; month: number | null; floor: number; costPct: number; replacement: number }
  /** Index of the inheritance that delivers it, or null for the home owned today. */
  inheritance: number | null
  sellOnReceipt: boolean
  /** A home bought later, by a house goal: it begins (with its mortgage) at the purchase month [FR-GOAL-4]. */
  purchase?: PurchasePlan
}

export function section121Exclusion(status: FilingStatus): number {
  return status === 'mfj' ? 500_000 : 250_000
}

export type SaleResult = { netProceeds: number; gain: number; newValue: number; newBasis: number; stillOwned: boolean }

/**
 * Sells at `value` (nominal); `replacement` is the nominal cost of a replacement home (0 = none) and `loanBalance`
 * the mortgage paid off at closing. The loan does not change the gain (amount realized less basis).
 */
export function sellProperty(
  p: EngineProperty,
  value: number,
  basis: number,
  replacement: number,
  status: FilingStatus,
  loanBalance = 0,
): SaleResult {
  const net = value * (1 - p.sale.costPct)
  const exclusion = p.primaryResidence ? section121Exclusion(status) : 0
  const gain = Math.max(0, net - basis - exclusion)
  const cash = net - loanBalance
  if (replacement > 0)
    return { netProceeds: cash - replacement, gain, newValue: replacement, newBasis: replacement, stillOwned: true }
  return { netProceeds: cash, gain, newValue: 0, newBasis: 0, stillOwned: false }
}
