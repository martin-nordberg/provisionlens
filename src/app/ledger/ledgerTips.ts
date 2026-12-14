// Tooltips for the ledger pages' inputs and column headings [FR-UI-37], 5–40 words each (test/app/ledgerTips.test.ts).

export const LEDGER_TIPS = {
  'account.name':
    'The account’s name, unique within its category. Renaming it never changes any plan or budget result.',
  'account.description':
    'An optional note about the account, such as the bank or the last digits of the account number.',
  'account.parent':
    'The category the account is filed under. Moving it changes only where it appears in trees and reports.',
  'account.primary':
    'Primary accounts are the ones you use most, such as checking and credit cards. They get shortcuts on the Past pages.',
  'account.role':
    'What the account is, such as checking, a Roth IRA or a mortgage. Budgets, taxes and plans use the role, never the name.',
  'category.defaultRole':
    'The role new accounts in this category get. You can still change each account’s role afterward.',
  'revalue.date': 'The date of the statement or estimate. The change is entered on this date.',
  'revalue.value':
    'What the account is worth on that date. The difference from the register’s balance is entered against Net Worth.',
  'category.name': 'The category’s name, unique within its parent. Categories group accounts in trees and reports.',
  'category.description': 'An optional note about what belongs in this category.',
  'category.parent': 'The category this one is filed under. A category can’t be moved inside itself.',
  'new.account': 'The new account’s name. Press Enter to add it, or Escape to cancel.',
  'new.category': 'The new category’s name. Press Enter to add it, or Escape to cancel.',
  'vendor.name': 'Who you pay or who pays you, as it should appear in registers. Names are unique.',
  'vendor.description': 'An optional note about the vendor, such as what you usually buy there.',
  'vendor.defaultAccount':
    'The account a new transaction with this vendor is filed to, such as Groceries for a grocery store. You can change it on each transaction.',
  'vendor.matchPatterns':
    'Import rules: text in a bank file’s description that means this vendor, separated by commas. Imports then use its default account.',
  'vendor.active': 'Inactive vendors are hidden from suggestions when you enter transactions, but their history stays.',
  'txn.date':
    'The date on the bank or card statement. The register, balance checks and reports all use it. Shortcuts: t today, + and − a day, PageUp and PageDown a month.',
  'txn.code': 'An optional check number or reference code.',
  'txn.vendor': 'Who you paid or who paid you. Picking a vendor fills in its default account.',
  'txn.repeat':
    'Copies the description, accounts and amounts of the vendor’s latest transaction in this register. Keeps the date and number. Offered once you choose a vendor, until you change anything else.',
  'txn.description': 'A note about the transaction. Needed when there is no vendor.',
  'txn.review': 'Marks the transaction to check later; it appears on the review list.',
  'split.account':
    'The other account on this line: an expense or income account, or another account for a transfer. Add a line to split.',
  'check.date': 'The date of the statement. The check compares the balance at the end of this day.',
  'check.balance':
    'The balance the statement shows. The register marks the check as confirmed when its own balance agrees, or shows the difference.',
  'split.amount':
    'This line’s amount, in one column or the other (never negative). The register account’s total works itself out. Arithmetic such as 45.50 + 4.50 works.',
} as const

export type LedgerTipKey = keyof typeof LEDGER_TIPS
