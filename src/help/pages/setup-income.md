# Other income

Income besides pay and Social Security. **Pensions and annuities** pay a monthly amount from a start date, with an optional cost-of-living raise and a survivor's share. **Other income** covers anything else, such as part-time work in retirement or royalties: each has its owner, start (and end), how it rises with inflation, and how it's taxed. Rent from other real estate is on Home.

## From your income accounts

Each income account in the **Pension** or **Annuity** role is in the plan once the account has its **monthly payment** and **first payment**, entered in **Accounts and categories** from the pension statement or annuity contract, with its COLA, survivor share and, for an annuity bought with after-tax money, its exclusion ratio and basis. Each account in the **Other taxable income** or **Other non-taxable income** role with a **yearly amount** is in the plan the same way; its role says how it's taxed. One-off income, with no yearly amount, isn't.

A scenario can change any figure for itself (the account keeps its own) or leave the income out. **Save to the account** writes the scenario's figures to the account, which ends the overrides. Once payments start, the page shows what the ledger received over the twelve months before the plan's start beside what the plan expects, so a wrong amount stands out.

## A pension with a choice still to make

A pension often offers a choice before payments start: a **lump sum**, a **single life** annuity, or **joint and survivor** at 50% or 100%, which pays less each month but keeps paying the spouse after the owner dies. **Add a pending choice** on the pension (an income account in the **Pension** role) and enter each option: its monthly payment, first payment and survivor share, or for the lump sum, its amount and when it's paid. A lump sum is rolled into a traditional IRA, taxed as it's withdrawn.

Until you choose, the plan assumes the first option. The **Retiring Years Console** runs every option at the recommended claiming date on the same simulated paths, recommends the one with the highest median after-tax terminal wealth among those that meet the success floor (or else the highest success probability), and says why, with when each annuity pays as much as the lump sum. **Choose** there writes the option to the account: an annuity's payment, first payment and survivor share become the account's own; a lump sum stays a choice, marked chosen, until the money moves.

## Planned income

A pension that hasn't started and has no account yet, or income that's only an idea (consulting after retiring), is **planned**: it has its own figures in the tables below. Once its account exists, give the account its role and figures, and delete the planned row.

To [[annuitize]] an account, link the Annuity income account to the account that pays for it: **Paid for by** names a deferred annuity, traditional IRA or traditional employer plan, **Amount used** how much of it (empty uses the whole balance), and **Quote's premium** the premium the quote's monthly payment is for. In the month of the first payment the plan moves that money out of the account and starts the payments, so nothing is counted twice; the section says "Paid for by …" under its name. If less is there than the amount used, the plan uses what's there and scales the payment by it over the quote's premium. The payments are taxed as the money would have been: a traditional account's in full, a deferred annuity's by the [[exclusion ratio]] until the [[investment in the contract]] carried over from it is recovered. The year's RMD is still figured on the traditional account's full balance; the money leaves its RMD base from the next year. The role map flags an annuity whose own tax facts disagree with its link. Each of the three can be overridden in a scenario.

Still deciding whether to annuitize, or on which quote? **Add a pending choice** under a linked annuity: one option is **Keep the account**, and each other option is a quote, with its monthly payment, first payment, survivor share and the premium it's for. The plan assumes the first option until one is chosen; the Retiring Years Console compares them. Choosing keep leaves the account invested and the choice on record, marked chosen; choosing a quote writes its payment to the account.

See [Plan an annuity](help:plan-an-annuity) for which role to use.
