import { createId } from '@paralleldrive/cuid2'
import { z } from 'zod'

/** Schema for a budget line ID. */
export const bdlnIdLength = 28
export const bdlnIdPrefix = 'bdln'
export const bdlnIdSchema = z
  .cuid2({ message: `Budget line ID must be a string in CUID2 format with prefix '${bdlnIdPrefix}'.` })
  .trim()
  .length(bdlnIdLength)
  .startsWith(bdlnIdPrefix)
  .brand('BdlnId')
export type BdlnId = z.infer<typeof bdlnIdSchema>

/** Generates a new ID for a budget line. */
export const genBdlnId: () => BdlnId = () => bdlnIdSchema.parse(bdlnIdPrefix + createId())
