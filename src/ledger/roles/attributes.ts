import { z } from 'zod'
import { paycheckSchema } from '@/ledger/paychecks/paycheck.ts'
import { pensionChoiceSchema } from '@/ledger/pensions/choice.ts'
import { type AttrSpec, type RoleDef, type RoleId, roleCatalog } from '@/ledger/roles/catalog.ts'

// Role attributes as stored on an account [FR-ROLE-5]: a flat object keyed by the role's attribute specs. Every
// attribute is optional in storage, since facts can be filled in later; missing required ones are reported by
// validateRoles, never refused. Unknown keys are refused, so a typo can't hide a fact.

export type RoleAttrs = Readonly<Record<string, unknown>>

const ownerSchema = z.enum(['person1', 'person2', 'joint'])

/** A calendar date, any year from 1900 (the ledger's own dates are 20xx; facts such as birth dates are older). */
const factDateSchema = z
  .string()
  .regex(/^(19|20)\d\d-\d\d-\d\d$/, 'Use a date like 1950-06-30.')
  .refine((s) => {
    const d = new Date(`${s}T00:00:00Z`)
    return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s
  }, 'Not a calendar date.')

function attrSchema(spec: AttrSpec): z.ZodType {
  switch (spec.kind) {
    case 'owner':
      return spec.allowJoint
        ? ownerSchema
        : ownerSchema.refine((v) => v !== 'joint', 'This role belongs to one person, not jointly.')
    case 'money':
      return z.int().min(0)
    case 'rate':
      return z.number().finite().min(0).max(1)
    case 'months':
      return z.int().min(1).max(1200)
    case 'date':
      return factDateSchema
    case 'text':
      return z.string().trim().min(1).max(200)
    case 'boolean':
      return z.boolean()
    case 'choice':
      return z.enum(spec.options.map((o) => o.value) as [string, ...string[]])
    case 'indexing':
      return z.union([z.enum(['inflation', 'medical', 'none']), z.number().finite().min(-0.5).max(0.5)])
    case 'link':
      return z.string().min(1)
    case 'paycheck':
      return paycheckSchema
    case 'pension-choice':
      return pensionChoiceSchema
  }
}

const schemas = new Map<RoleId, z.ZodType<Record<string, unknown>>>()

/** The Zod schema for a role's attributes: every key optional, nothing else allowed. */
export function roleAttrsSchema(role: RoleId): z.ZodType<Record<string, unknown>> {
  let schema = schemas.get(role)
  if (!schema) {
    const def: RoleDef = roleCatalog[role]
    schema = z.strictObject(Object.fromEntries(def.attrs.map((a) => [a.key, attrSchema(a).optional()])))
    schemas.set(role, schema)
  }
  return schema
}

/** The attribute problems of `attrs` for `role`, as messages keyed by attribute ("" for unknown keys). */
export function attrProblems(role: RoleId, attrs: RoleAttrs): { attr: string; message: string }[] {
  const result = roleAttrsSchema(role).safeParse(attrs)
  if (result.success) return []
  return result.error.issues.map((issue) => {
    if (issue.code === 'unrecognized_keys') {
      return { attr: issue.keys.join(', '), message: `${roleCatalog[role].label} has no ${issue.keys.join(', ')}.` }
    }
    const attr = String(issue.path[0] ?? '')
    const label = roleCatalog[role].attrs.find((a) => a.key === attr)?.label ?? attr
    return { attr, message: `${label}: ${issue.message}` }
  })
}

/** Keeps only the attributes `role` defines (when an account changes role, FR-ROLE-9). */
export function attrsForRole(role: RoleId, attrs: RoleAttrs): Record<string, unknown> {
  const keys = new Set(roleCatalog[role].attrs.map((a) => a.key))
  return Object.fromEntries(Object.entries(attrs).filter(([k, v]) => keys.has(k) && v !== undefined))
}
