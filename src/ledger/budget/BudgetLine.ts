import { z } from 'zod'
import { acctCtgIdSchema } from '@/ledger/accountCategories/AcctCtgId.ts'
import { acctIdSchema } from '@/ledger/accounts/AcctId.ts'
import { bdgtIdSchema } from '@/ledger/budget/BdgtId.ts'
import { bdlnIdSchema } from '@/ledger/budget/BdlnId.ts'
import { patternSchema } from '@/ledger/budget/pattern.ts'
import { descriptionSchema } from '@/ledger/core/Description.ts'
import { hlcSchema } from '@/ledger/core/HybridLogicalClock.ts'
import { origIdSchema } from '@/ledger/origins/OrigId.ts'
import { vndrIdSchema } from '@/ledger/vendors/VndrId.ts'

// A budget line [FR-BUD-2, FR-BUD-3, FR-BUD-5]: one pattern on one account or account category, optionally for one
// vendor, stored as a change-log entity like the ledger's own [D: OQ-STO-6]. Rollups come from the category tree, so a
// line has no budget category of its own (FR-BUD-4).

/** What a line carries apart from its identity and budget: the part a budget's original snapshot keeps. */
export const budgetLineBodySchema = z.strictObject({
  /** The account the line is on (INCOME, EXPENSE, ASSET or LIABILITY), or… */
  acctId: acctIdSchema.optional(),
  /** …the category it is on, whose accounts' actuals roll up to it [D: OQ-BUD-2]. */
  acctCtgId: acctCtgIdSchema.optional(),
  /** Only this vendor's entries count; the account's other entries go to "other" [D: OQ-BUD-3]. */
  vndrId: vndrIdSchema.optional(),
  description: descriptionSchema,
  pattern: patternSchema,
  /** Unspent amounts carry into later months [FR-BUD-20, D: OQ-BUD-10]. */
  rollover: z.boolean().optional(),
  /** An irregular line's running "set aside" amount, virtual inside a cash account [D: OQ-BUD-9]. */
  earmark: z.boolean().optional(),
  /**
   * The plan's goal this line pays for (P15.8, Q12): a one-time line offered when the year's budget was started, for a
   * goal that spends that year. The plan counts it as the goal's spending, not the budget's, and it doesn't roll forward.
   */
  goalId: z.string().min(1).max(100).optional(),
})
export type BudgetLineBody = z.infer<typeof budgetLineBodySchema>

export const budgetLineAttributesSchema = budgetLineBodySchema.extend({
  id: bdlnIdSchema,
  origId: origIdSchema,
  bdgtId: bdgtIdSchema,
})

export const budgetLineReadSchema = budgetLineAttributesSchema.readonly()
export type BudgetLine = z.infer<typeof budgetLineReadSchema>

export const budgetLineCreationEventSchema = budgetLineAttributesSchema
  .extend({
    description: budgetLineAttributesSchema.shape.description.default(descriptionSchema.parse('')),
    hlc: hlcSchema.optional(),
  })
  .readonly()
export type BudgetLineCreationEvent = z.infer<typeof budgetLineCreationEventSchema>

export const budgetLinePatchEventSchema = z
  .strictObject({
    id: bdlnIdSchema,
    origId: origIdSchema,
    hlc: hlcSchema.optional(),
    /** null clears the account, category or vendor (a line moves between an account and a category). */
    acctId: acctIdSchema.nullable().optional(),
    acctCtgId: acctCtgIdSchema.nullable().optional(),
    vndrId: vndrIdSchema.nullable().optional(),
    description: descriptionSchema.optional(),
    pattern: patternSchema.optional(),
    rollover: z.boolean().optional(),
    earmark: z.boolean().optional(),
    /** null unlinks the line from its goal. */
    goalId: z.string().min(1).max(100).nullable().optional(),
  })
  .readonly()
export type BudgetLinePatchEvent = z.infer<typeof budgetLinePatchEventSchema>

export const budgetLineDeletionEventSchema = z.object({
  id: bdlnIdSchema,
  origId: origIdSchema,
  hlc: hlcSchema.optional(),
})
export type BudgetLineDeletionEvent = z.infer<typeof budgetLineDeletionEventSchema>
