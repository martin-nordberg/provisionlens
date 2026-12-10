import type { DbDriver } from '@/store/driver/DbDriver.ts'

/**
 * Creates every table this store needs, in a fresh :memory: database. There is no migration system here (see
 * documentation/materialized-store.md §3): a MaterializedStore is rebuilt from nothing every time it's
 * constructed, so there is never old data to evolve in place -- just one fixed schema, always.
 */
export function createSchema(db: DbDriver): void {
  db.exec(`
        CREATE TABLE account_categories (
            id            TEXT PRIMARY KEY,
            orig_id       TEXT NOT NULL,
            parent_ctg_id TEXT REFERENCES account_categories (id),
            acct_type     TEXT NOT NULL,
            name          TEXT NOT NULL,
            description   TEXT NOT NULL,
            default_role  TEXT,
            is_deleted    INTEGER NOT NULL DEFAULT 0
        )
    `)
  db.exec(`CREATE INDEX account_categories_parent_ctg_id_idx ON account_categories (parent_ctg_id)`)

  db.exec(`
        CREATE TABLE accounts (
            id            TEXT PRIMARY KEY,
            orig_id       TEXT NOT NULL,
            parent_ctg_id TEXT NOT NULL REFERENCES account_categories (id),
            acct_type     TEXT NOT NULL,
            name          TEXT NOT NULL,
            description   TEXT NOT NULL,
            is_primary    INTEGER NOT NULL,
            role          TEXT NOT NULL,
            role_attrs    TEXT NOT NULL,
            is_deleted    INTEGER NOT NULL DEFAULT 0
        )
    `)
  db.exec(`CREATE INDEX accounts_parent_ctg_id_idx ON accounts (parent_ctg_id)`)

  db.exec(`
        CREATE TABLE vendors (
            id              TEXT PRIMARY KEY,
            orig_id         TEXT NOT NULL,
            name            TEXT NOT NULL,
            description     TEXT NOT NULL,
            default_acct_id TEXT REFERENCES accounts (id),
            is_active       INTEGER NOT NULL,
            match_patterns  TEXT,
            is_deleted      INTEGER NOT NULL DEFAULT 0
        )
    `)

  db.exec(`
        CREATE TABLE transactions (
            id           TEXT PRIMARY KEY,
            orig_id      TEXT NOT NULL,
            post_date    TEXT NOT NULL,
            cleared_date TEXT,
            code         TEXT NOT NULL,
            vndr_id      TEXT REFERENCES vendors (id),
            description  TEXT NOT NULL,
            needs_review INTEGER NOT NULL,
            import_id    TEXT,
            is_deleted   INTEGER NOT NULL DEFAULT 0
        )
    `)
  db.exec(`CREATE INDEX transactions_post_date_idx ON transactions (post_date)`)
  db.exec(`CREATE INDEX transactions_vndr_id_idx ON transactions (vndr_id)`)

  db.exec(`
        CREATE TABLE entries (
            id             INTEGER PRIMARY KEY,
            transaction_id TEXT NOT NULL REFERENCES transactions (id),
            ordinal        INTEGER NOT NULL,
            acct_id        TEXT NOT NULL REFERENCES accounts (id),
            debit_cents    INTEGER NOT NULL,
            credit_cents   INTEGER NOT NULL
        )
    `)
  db.exec(`CREATE INDEX entries_transaction_id_idx ON entries (transaction_id)`)
  db.exec(`CREATE INDEX entries_acct_id_idx ON entries (acct_id)`)

  db.exec(`
        CREATE TABLE balance_assertions (
            id            TEXT PRIMARY KEY,
            orig_id       TEXT NOT NULL,
            acct_id        TEXT NOT NULL REFERENCES accounts (id),
            assertion_date TEXT NOT NULL,
            balance_cents  INTEGER NOT NULL,
            is_deleted     INTEGER NOT NULL DEFAULT 0
        )
    `)
  db.exec(`CREATE INDEX balance_assertions_acct_id_idx ON balance_assertions (acct_id)`)

  db.exec(`
        CREATE TABLE budgets (
            id          TEXT PRIMARY KEY,
            orig_id     TEXT NOT NULL,
            year        INTEGER NOT NULL,
            status      TEXT NOT NULL,
            description TEXT NOT NULL,
            extra       TEXT NOT NULL,
            is_deleted  INTEGER NOT NULL DEFAULT 0
        )
    `)

  db.exec(`
        CREATE TABLE budget_lines (
            seq          INTEGER PRIMARY KEY,
            id           TEXT NOT NULL UNIQUE,
            orig_id      TEXT NOT NULL,
            bdgt_id      TEXT NOT NULL REFERENCES budgets (id),
            acct_id      TEXT REFERENCES accounts (id),
            acct_ctg_id  TEXT REFERENCES account_categories (id),
            vndr_id      TEXT REFERENCES vendors (id),
            description  TEXT NOT NULL,
            pattern      TEXT NOT NULL,
            rollover     INTEGER,
            earmark      INTEGER,
            goal_id      TEXT,
            is_deleted   INTEGER NOT NULL DEFAULT 0
        )
    `)
  db.exec(`CREATE INDEX budget_lines_bdgt_id_idx ON budget_lines (bdgt_id)`)

  db.exec(`
        CREATE TABLE origins (
            id         TEXT PRIMARY KEY,
            name       TEXT NOT NULL,
            ip_address TEXT
        )
    `)
}
