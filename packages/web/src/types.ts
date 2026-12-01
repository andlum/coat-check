import type { PgColumn, PgDatabase, PgTable } from 'drizzle-orm/pg-core'

/** Any Drizzle Postgres database, whichever driver is behind it. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type Db = PgDatabase<any, any, any>

/** The transaction handle `db.transaction` gives its callback. */
export type Tx = Parameters<Parameters<Db['transaction']>[0]>[0]

/**
 * Your own tables, pointed at by column. coat-check never defines tables; it reads and writes yours.
 * `deletedAt` must be a nullable timestamp column.
 */
export interface AccountTables {
  users: { table: PgTable; id: PgColumn; email: PgColumn; name: PgColumn; deletedAt: PgColumn }
  sessions: { table: PgTable; userId: PgColumn }
}

/** The one user row coat-check reads, as it hands it to your hooks. */
export interface AccountUser {
  id: string
  email: string
  name: string
  deletedAt: Date | null
}

/** Sends one plain-text email. Wrap whatever mailer you use. */
export type Send = (mail: { to: string; subject: string; text: string }) => Promise<void>

export type AuditEvent =
  | { action: 'account.delete'; actorId: string; userId: string; self: boolean }
  | { action: 'account.restore'; actorId: string; userId: string; deletedAt: Date }
  | { action: 'account.erase'; userId: string; deletedAt: Date }
  | { action: 'account.demo-seed'; userId: string }

/** Writes one audit row inside the same transaction as the change it records. */
export type Audit = (tx: Tx, event: AuditEvent) => Promise<void>

/**
 * What erasing a person means for one table: `erase` deletes their rows, `keep` leaves them (say why:
 * tax records, an audit trail), `scrub` keeps the row and removes the person from it.
 */
export type TableRule = { action: 'erase' | 'keep' | 'scrub'; reason: string }

/** One rule per table, keyed by the table's name in the database. */
export type TableRules = Record<string, TableRule>
