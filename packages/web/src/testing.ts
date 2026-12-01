import { getTableName, is } from 'drizzle-orm'
import { getTableConfig, PgTable } from 'drizzle-orm/pg-core'

import type { AccountTables, TableRules } from './types.js'

export type { TableRule, TableRules } from './types.js'

/**
 * The Postgres tables in a Drizzle schema module (`import * as schema from './schema'`).
 *
 * It throws when it finds none. If an app ends up with two copies of drizzle-orm, no table passes the
 * check here, and a guard that quietly saw zero tables would pass while checking nothing.
 */
function schemaTables(schema: Record<string, unknown>): PgTable[] {
  const found = Object.values(schema).filter((value): value is PgTable => is(value, PgTable))
  if (found.length === 0) {
    throw new Error(
      'coat-check: found no Postgres tables in the schema. Pass the module that exports your pgTable() tables, ' +
        'and check that only one copy of drizzle-orm is installed.',
    )
  }
  return found
}

/** Every table name in the schema, sorted. Throws when it finds no tables. */
export function schemaTableNames(schema: Record<string, unknown>): string[] {
  return [...new Set(schemaTables(schema).map((table) => getTableName(table)))].sort()
}

/** Tables in the schema that have no rule. A new table lands here until someone decides. */
export function unclassifiedTables(schema: Record<string, unknown>, rules: TableRules): string[] {
  return schemaTableNames(schema).filter((name) => !Object.hasOwn(rules, name))
}

/** Rules for tables the schema no longer has. */
export function unknownTables(schema: Record<string, unknown>, rules: TableRules): string[] {
  const names = new Set(schemaTableNames(schema))
  return Object.keys(rules)
    .filter((name) => !names.has(name))
    .sort()
}

/** Rules whose reason is empty. */
export function rulesWithoutReason(rules: TableRules): string[] {
  return Object.entries(rules)
    .filter(([, rule]) => rule.reason.trim() === '')
    .map(([name]) => name)
    .sort()
}

/**
 * Every foreign key in the schema that points at the users table. Each one is a row that blocks
 * deleting the user until your `eraseRows` deals with it, so compare this list with your rules.
 * A plain column that holds a user id without a foreign key is not found.
 */
export function foreignKeysToUsers(
  schema: Record<string, unknown>,
  tables: AccountTables,
): { table: string; column: string }[] {
  const found: { table: string; column: string }[] = []
  for (const table of schemaTables(schema)) {
    for (const foreignKey of getTableConfig(table).foreignKeys) {
      const reference = foreignKey.reference()
      if (reference.foreignTable !== tables.users.table) continue
      for (const column of reference.columns) found.push({ table: getTableName(table), column: column.name })
    }
  }
  return found.sort((a, b) => a.table.localeCompare(b.table) || a.column.localeCompare(b.column))
}
