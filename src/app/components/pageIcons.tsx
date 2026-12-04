import { createLucideIcon, type LucideIcon } from 'lucide-react'

// Page icons [FR-UI-21]: a page's icon shows on its tile on the section's main page and left of its title. Most come
// from lucide; a few are Checquery's hand-drawn glyphs (24×24 stroke paths, from its client's nav/icons.ts), kept so
// the ledger pages look as they did there.

const strokeIcon = (name: string, d: string): LucideIcon => createLucideIcon(name, [['path', { d, key: 'p' }]])

export const RegisterIcon = strokeIcon(
  'RegisterIcon',
  'M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2m-3 7h3m-3 4h3m-6-4h.01M9 16h.01',
)

export const IncomeLogIcon = strokeIcon('IncomeLogIcon', 'M6 18L18 6M18 6H10M18 6v8')

export const ExpenseLogIcon = strokeIcon('ExpenseLogIcon', 'M6 6L18 18M18 18H10M18 18v-8')

export const BalanceSheetIcon = strokeIcon(
  'BalanceSheetIcon',
  'M3 6l3 1m0 0l-3 9a5.002 5.002 0 006.001 0M6 7l3 9M6 7l6-2m6 2l3-1m-3 1l-3 9a5.002 5.002 0 006.001 0M18 7l3 9m-3-9l-6-2m0-2v2m0 16V5m0 16H9m3 0h3',
)

export const IncomeStatementIcon = strokeIcon(
  'IncomeStatementIcon',
  'M8 13v-1m4 1v-3m4 3V8M8 21l4-4 4 4M3 4h18M4 4h16v12a1 1 0 01-1 1H5a1 1 0 01-1-1V4z',
)

export const VendorsIcon = strokeIcon(
  'VendorsIcon',
  'M17 20h5v-2a3 3 0 00-5.356-1.857M17 20H7m10 0v-2c0-.656-.126-1.283-.356-1.857M7 20H2v-2a3 3 0 015.356-1.857M7 20v-2c0-.656.126-1.283.356-1.857m0 0a5.002 5.002 0 019.288 0M15 7a3 3 0 11-6 0 3 3 0 016 0zm6 3a2 2 0 11-4 0 2 2 0 014 0zM7 10a2 2 0 11-4 0 2 2 0 014 0z',
)

/** A bare exclamation point: an item that still needs something (Setup's list). */
export const ExclamationIcon = strokeIcon('ExclamationIcon', 'M12 4v10M12 19.5h.01')
