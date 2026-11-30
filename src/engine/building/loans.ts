// Loan amortization, shared by the budget (loan-payment lines, FR-BUD-6) and the Building Years engine (P8). A level
// monthly payment pays the month's interest (the balance times the monthly rate) first and the rest goes to principal;
// any extra payment is all principal; the last payment is only what is owed. Unit-agnostic: the budget passes integer
// cents and rounds each month's interest to the cent, as lenders do; the planning engine passes dollars unrounded.

export interface AmortizationRow {
  /** 1-based payment number. */
  n: number
  interest: number
  principal: number
  /** Balance after this payment. */
  balance: number
}

export interface AmortizationInput {
  balance: number
  /** Annual rate as a fraction. */
  annualRate: number
  /** Level payment (interest and principal). */
  payment: number
  /** Regular extra principal with each payment. */
  extra?: number
  /** Rounds each month's interest (Math.round for cents); none by default. */
  round?: (x: number) => number
}

/** The next `count` payments, stopping when the loan is paid off. A payment that doesn't cover interest never pays off. */
export function amortize(input: AmortizationInput, count: number): AmortizationRow[] {
  const i = input.annualRate / 12
  const round = input.round ?? ((x: number) => x)
  const rows: AmortizationRow[] = []
  let balance = input.balance
  for (let n = 1; n <= count && balance > 0; n++) {
    const interest = round(balance * i)
    const principal = Math.min(balance, Math.max(0, input.payment - interest) + (input.extra ?? 0))
    balance -= principal
    rows.push({ n, interest, principal, balance })
  }
  return rows
}

/** The level payment that retires `balance` in `n` monthly payments. */
export function levelPayment(balance: number, annualRate: number, n: number): number {
  const i = annualRate / 12
  return i === 0 ? balance / n : (balance * i) / (1 - (1 + i) ** -n)
}
