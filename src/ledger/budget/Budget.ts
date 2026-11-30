import { z } from 'zod'
import { acctIdSchema } from '@/ledger/accounts/AcctId.ts'
import { bdgtIdSchema } from '@/ledger/budget/BdgtId.ts'
import { bdlnIdSchema } from '@/ledger/budget/BdlnId.ts'
import { budgetLineBodySchema } from '@/ledger/budget/BudgetLine.ts'
import { seasonalProfileSchema } from '@/ledger/budget/pattern.ts'
import { descriptionSchema } from '@/ledger/core/Description.ts'
import { hlcSchema } from '@/ledger/core/HybridLogicalClock.ts'
import { origIdSchema } from '@/ledger/origins/OrigId.ts'

// A budget [FR-BUD-1, FR-BUD-15]: one calendar year [D: OQ-BUD-4], with a status. Up to three are open at once (this
// year's, active; next year's and the year after's, drafts) [D: OQ-BUD-18]; past budgets stay, closed, for comparison.

export const budgetStatusSchema = z.enum(['draft', 'active', 'closed'])
export type BudgetStatus = z.infer<typeof budgetStatusSchema>

/** At most this many budgets are open (draft or active) at once [D: OQ-BUD-18]. */
export const maxOpenBudgets = 3

/** A line as the budget's original version kept it [FR-BUD-15, D: OQ-BUD-5]. */
export const originalLineSchema = budgetLineBodySchema.extend({ id: bdlnIdSchema })
export type OriginalLine = z.infer<typeof originalLineSchema>

export const budgetAttributesSchema = z.strictObject({
  id: bdgtIdSchema,
  origId: origIdSchema,
  year: z.number().int().min(2000).max(2099),
  status: budgetStatusSchema,
  description: descriptionSchema,
  /** The lines as they were when the budget became active; later edits change only the current lines. */
  original: z.array(originalLineSchema).max(5000).optional(),
  /** The budget's own seasonal profiles, beside the built-in ones [FR-BUD-10]. */
  profiles: z.array(seasonalProfileSchema).max(50).optional(),
  /** Cash flow [FR-BUD-19]: the cash accounts projected, and the month-end floor (cents) below which a month is flagged. */
  cashAcctIds: z.array(acctIdSchema).max(50).optional(),
  cashFloor: z.number().int().nonnegative().optional(),
})

export const budgetReadSchema = budgetAttributesSchema.readonly()
export type Budget = z.infer<typeof budgetReadSchema>

export const budgetCreationEventSchema = budgetAttributesSchema
  .extend({
    status: budgetAttributesSchema.shape.status.default('draft'),
    description: budgetAttributesSchema.shape.description.default(descriptionSchema.parse('')),
    hlc: hlcSchema.optional(),
  })
  .readonly()
export type BudgetCreationEvent = z.infer<typeof budgetCreationEventSchema>

export const budgetPatchEventSchema = budgetAttributesSchema
  .omit({ year: true })
  .extend({ hlc: hlcSchema.optional() })
  .partial({ status: true, description: true, original: true, profiles: true, cashAcctIds: true, cashFloor: true })
  .readonly()
export type BudgetPatchEvent = z.infer<typeof budgetPatchEventSchema>

export const budgetDeletionEventSchema = z.object({
  id: bdgtIdSchema,
  origId: origIdSchema,
  hlc: hlcSchema.optional(),
})
export type BudgetDeletionEvent = z.infer<typeof budgetDeletionEventSchema>
