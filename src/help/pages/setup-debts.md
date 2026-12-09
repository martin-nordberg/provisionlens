# Debts

Every loan in the ledger is a debt in the plan: the mortgage, student, auto and personal loans, home equity, and a credit card whose balance you carry. Debts belong to the current [[scenario]]; **Building Years › Debt payoff** shows the result.

## From the ledger

Each loan account brings its own facts:

- **Balance**: what's owed the day before the plan starts, from the account's transactions.
- **Rate** and **payment**: from the account's role (set them in **Role map** or **Accounts and categories**).

A scenario can override any of them, for instance to try a lower rate. **Use the ledger's** ends the override, and **Save to the account** writes the new rate or payment to the account so every scenario gets it. The scenario also keeps what's about the future: a date the rest of a loan is forgiven, and for the mortgage, extra principal each month.

A loan without a rate or payment is left out of the plan, with a warning, until they're entered. A credit card without them is paid in full each month: its purchases are spending, not debt. Turn off **In this scenario** to leave a loan out of one scenario.

The **mortgage** is the loan in the mortgage role that's secured by the home. It's the home's mortgage (see **Home**) when the scenario has a home: it stops at payoff or a sale, and its interest is an itemized deduction. A mortgage on other real estate is paid like any other debt.

## Planned debts

A debt that doesn't exist yet, such as a future car loan, is entered here with its own balance, rate and payment. Once the loan is opened, give its account the right role and remove the planned debt.

## Paying them down

Payments are spending. Extra money goes by the **strategy**: minimum payments only, highest rate first, smallest balance first, or one loan first, with an **extra** amount a month on top. Paid-off loans' payments join the extra.

Because the plan pays each loan's interest itself, the budget's loan interest lines aren't counted again as spending.
