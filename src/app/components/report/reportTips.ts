// Tooltips for the report pages' inputs [FR-UI-37], 5–40 words each (test/app/ledgerTips.test.ts).

export const REPORT_TIPS = {
  period:
    'The dates the report adds up, by posted date: a year, quarter or month, this year so far, the last 12 months, or your own range.',
  asOf: 'Balances at the end of this period, or today for the period you are in.',
  compare: 'Adds a column for another period and the change from it: the period before, or the same period last year.',
  group:
    'How rows are grouped: by your category tree, by account role, by planning group (such as housing or giving), or by vendor.',
  hideZero: 'Leaves out accounts and groups with nothing in every column.',
  columns: 'One column for the period, or one for each month of its year, or one for each of several years.',
  years: 'How many earlier years to show beside the chosen year. The change column compares it with the year before.',
  months: 'How many complete months to average, ending with last month. This month is left out because it isn’t over.',
  span: 'How far back the chart and table go, ending with this month.',
  account: 'The account whose balance is shown. Liabilities, such as cards and loans, show what you owe.',
  givingYears: 'How many years to show, ending with the chosen year. Each year is its own column.',
  reviewDays: 'Transactions posted more than this many days ago that still haven’t cleared the bank are listed.',
  'view.name': 'A name for these filters, such as "Groceries this year". Saved views open the report as it is now.',
  'view.pinHome': 'Lists the view on Home, so it is one click away.',
  'view.pinMenu': 'Lists the view in its section’s menu at the top of the page.',
  'search.from': 'Only transactions posted on or after this date. Leave it blank to search from the beginning.',
  'search.to': 'Only transactions posted on or before this date. Leave it blank to search to the end.',
  'search.text': 'Words in the description, the check number or the vendor’s name. Case doesn’t matter.',
  'search.account': 'Only transactions with an entry in this account.',
  'search.vendor': 'Only transactions with this vendor.',
  'search.min': 'Only transactions with an entry of at least this amount.',
  'search.max': 'Only transactions with an entry of at most this amount.',
  'search.review': 'Only transactions marked as needing review, such as imported ones whose category was guessed.',
  'search.cleared': 'Only transactions that have cleared the bank, or only those that haven’t yet.',
} as const
