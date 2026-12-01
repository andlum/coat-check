import { eq, getTableColumns } from 'drizzle-orm'
import type { PgColumn, PgTable } from 'drizzle-orm/pg-core'

import type { AccountTables, AccountUser, Tx } from './types.js'

/**
 * Reads the user row and locks it until the transaction ends. Delete, restore and erase all take this
 * same lock, so they can never act on the same account at once.
 */
export async function lockUser(tx: Tx, tables: AccountTables, userId: string): Promise<AccountUser | null> {
  const { users } = tables
  const [row] = await tx
    .select({ id: users.id, email: users.email, name: users.name, deletedAt: users.deletedAt })
    .from(users.table)
    .where(eq(users.id, userId))
    .for('update')
  if (!row) return null
  return {
    id: row.id as string,
    email: row.email as string,
    name: row.name as string,
    deletedAt: (row.deletedAt as Date | null) ?? null,
  }
}

/** Sets or clears `deletedAt` on one user row. */
export async function setDeletedAt(tx: Tx, tables: AccountTables, userId: string, value: Date | null): Promise<void> {
  const key = columnKey(tables.users.table, tables.users.deletedAt)
  await tx
    .update(tables.users.table)
    .set({ [key]: value })
    .where(eq(tables.users.id, userId))
}

/** Drizzle's `set()` wants the property name a column has on its table, not the column itself. */
function columnKey(table: PgTable, column: PgColumn): string {
  for (const [key, candidate] of Object.entries(getTableColumns(table))) {
    if (candidate === column) return key
  }
  throw new Error(`coat-check: column "${column.name}" is not a column of the table it was passed with`)
}
