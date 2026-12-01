import { drizzle as drizzleNodePostgres } from 'drizzle-orm/node-postgres'
import { drizzle as drizzlePostgresJs } from 'drizzle-orm/postgres-js'
import pg from 'pg'
import postgres from 'postgres'

import type { Db } from '../src/index.js'

export const TEST_DATABASE_URL =
  process.env.COAT_CHECK_TEST_DATABASE_URL ?? 'postgres://postgres:postgres@localhost:5432/coat_check_test'

export interface OpenDb {
  db: Db
  close: () => Promise<void>
}

/**
 * The two Postgres drivers the library promises to work on. Every database test runs once per entry,
 * because the drivers differ in how they run transactions and shape raw results.
 */
export const drivers: { name: string; open: () => OpenDb }[] = [
  {
    name: 'drizzle-orm/postgres-js',
    open() {
      const client = postgres(TEST_DATABASE_URL, { max: 5, onnotice: () => {} })
      return { db: drizzlePostgresJs(client), close: () => client.end() }
    },
  },
  {
    name: 'drizzle-orm/node-postgres',
    open() {
      const pool = new pg.Pool({ connectionString: TEST_DATABASE_URL, max: 5 })
      return { db: drizzleNodePostgres(pool), close: () => pool.end() }
    },
  },
]
