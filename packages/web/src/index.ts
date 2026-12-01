import type { PgDatabase } from 'drizzle-orm/pg-core'

/** Any Drizzle Postgres database, whichever driver is behind it. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type Db = PgDatabase<any, any, any>
