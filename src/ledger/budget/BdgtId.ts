import { createId } from '@paralleldrive/cuid2'
import { z } from 'zod'

/** Schema for a budget ID. */
export const bdgtIdLength = 28
export const bdgtIdPrefix = 'bdgt'
export const bdgtIdSchema = z
  .cuid2({ message: `Budget ID must be a string in CUID2 format with prefix '${bdgtIdPrefix}'.` })
  .trim()
  .length(bdgtIdLength)
  .startsWith(bdgtIdPrefix)
  .brand('BdgtId')
export type BdgtId = z.infer<typeof bdgtIdSchema>

/** Generates a new ID for a budget. */
export const genBdgtId: () => BdgtId = () => bdgtIdSchema.parse(bdgtIdPrefix + createId())
