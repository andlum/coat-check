import { APIError } from 'better-auth/api'
import { eq } from 'drizzle-orm'

import type { AccountTables, Db } from './types.js'

/** The `code` on the 403 a deleted account gets when it tries to sign in. */
export const ACCOUNT_DELETED_CODE = 'ACCOUNT_DELETED'

/**
 * The better-auth additional field for `deletedAt`. Put it in `user.additionalFields` so better-auth
 * knows the column exists; `input: false` stops a client from setting it.
 */
export const deletedAtUserField = { type: 'date', required: false, input: false } as const

/**
 * Makes the check for better-auth's `databaseHooks.session.create.before`. It throws a 403 whose code
 * is `ACCOUNT_DELETED_CODE` when the user's `deletedAt` is set, so no session is ever created for a
 * deleted account, whichever sign-in method was used.
 */
export function refuseDeletedAccount(db: Db, tables: AccountTables): (session: { userId: string }) => Promise<void> {
  return async (session) => {
    const [user] = await db
      .select({ deletedAt: tables.users.deletedAt })
      .from(tables.users.table)
      .where(eq(tables.users.id, session.userId))
      .limit(1)
    if (user?.deletedAt != null) {
      throw new APIError('FORBIDDEN', { code: ACCOUNT_DELETED_CODE, message: 'This account has been deleted.' })
    }
  }
}
