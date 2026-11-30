import type { DbDriver } from '@/store/driver/DbDriver.ts'

/**
 * Budgets and budget lines as change-log entities [FR-BUD-5, D: OQ-STO-6]: widens `actions.action_type`'s CHECK
 * constraint with their six action types and adds their lookup tables. SQLite can't alter a CHECK constraint, so the
 * actions table is rebuilt (copied into a new table, which then takes its name); the lookup tables' references to
 * `actions` are by name and survive. An older build then refuses the file by its schema version rather than failing
 * on an action type it doesn't know. Frozen, like every migration: the allowed values are literals here.
 */
const actionTypesAtV6 = [
  'create-account',
  'update-account',
  'delete-account',
  'create-account-category',
  'update-account-category',
  'delete-account-category',
  'create-vendor',
  'update-vendor',
  'delete-vendor',
  'create-vendor-category',
  'update-vendor-category',
  'delete-vendor-category',
  'create-transaction',
  'update-transaction',
  'delete-transaction',
  'create-balance-assertion',
  'update-balance-assertion',
  'delete-balance-assertion',
  'create-origin',
  'create-budget',
  'update-budget',
  'delete-budget',
  'create-budget-line',
  'update-budget-line',
  'delete-budget-line',
] as const

export function up(db: DbDriver): void {
  const allowed = actionTypesAtV6.map((t) => `'${t}'`).join(', ')
  db.exec(`
        CREATE TABLE actions_v6 (
            id                TEXT PRIMARY KEY,
            action_type       TEXT NOT NULL CHECK (action_type IN (${allowed})),
            hlc               TEXT NOT NULL,
            iv                TEXT NOT NULL,
            encrypted_payload TEXT NOT NULL
        )
    `)
  db.exec(`INSERT INTO actions_v6 (id, action_type, hlc, iv, encrypted_payload)
           SELECT id, action_type, hlc, iv, encrypted_payload FROM actions`)
  db.exec(`DROP TABLE actions`)
  db.exec(`ALTER TABLE actions_v6 RENAME TO actions`)
  db.exec(`CREATE UNIQUE INDEX actions_hlc_idx ON actions (hlc)`)

  db.exec(`
        CREATE TABLE budget_actions (
            actn_id TEXT PRIMARY KEY REFERENCES actions (id),
            bdgt_id TEXT NOT NULL
        )
    `)
  db.exec(`CREATE INDEX budget_actions_bdgt_id_idx ON budget_actions (bdgt_id)`)
  db.exec(`
        CREATE TABLE budget_line_actions (
            actn_id TEXT PRIMARY KEY REFERENCES actions (id),
            bdln_id TEXT NOT NULL
        )
    `)
  db.exec(`CREATE INDEX budget_line_actions_bdln_id_idx ON budget_line_actions (bdln_id)`)
}
