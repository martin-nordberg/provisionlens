# Accounts in the plan

The accounts the plan grows and draws from, in two parts.

**From the ledger:** every ledger account whose [[role]] the plan models (checking, savings, brokerage, IRAs, 401(k)s, an HSA, a [[529 plan]], a [[deferred annuity]]). Its type and owner come from its role, and its starting balance is the ledger's balance the day before the [[base date]]: the field shows which account it's from and the date, with a link to the account's register. Here you set this [[scenario]]'s assumptions about each one: its return preset (a mean or volatility you enter replaces the preset's), fee, and the facts the plan needs that the ledger doesn't keep, such as a taxable account's dividend yield.

Every such account is in every scenario. To plan one scenario without an account (say, money you won't touch), turn off its **In this scenario**; it stays listed, and the ledger keeps it.

When you change an account's role in the ledger, the plan follows at once: an IRA changed to a deferred annuity is a deferred annuity in every scenario. Its return and fee are kept; this scenario's other settings for the old kind no longer apply, and a note above the table says so until you choose **Save in its new kind** (or change any of its settings). An account changed to a role the plan doesn't model, such as Other asset, leaves the plan.

A **deferred annuity** (the **Deferred annuity (non-qualified)** role) grows at its return less its fee, with no tax until money comes out and no RMDs. Withdrawals are taxed gains first (see Strategy). Its **cost basis** column shows its [[investment in the contract]] from the account's role; enter a different figure to override it in this scenario, or clear it to use the ledger's again. At the first death it passes to the spouse; at the second, heirs pay income tax on its gain (the heir tax rate in Assumptions), since an annuity's basis isn't stepped up.

To try a different balance in one scenario, choose **Override in this scenario** under it. The field then shows "Overridden in this scenario" and the ledger's figure; **Use the ledger's** goes back. Change the real balance in the ledger instead.

**Planned accounts** are accounts the plan needs that don't exist yet, such as a future employer's 401(k). They live in the plan only, with the balance you enter. Once the real account is opened, give it its role in the ledger and remove the planned one.

The goals each account funds are listed below the tables. See [Accounts and roles](help:accounts-and-roles).

To annuitize an account or plan a deferred annuity, see [Plan an annuity](help:plan-an-annuity).
