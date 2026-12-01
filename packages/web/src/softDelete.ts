import { eq } from 'drizzle-orm'

import { accountDeletedEmail } from './emails.js'
import { lockUser, setDeletedAt } from './internal.js'
import { eraseAfter } from './window.js'
import type { AccountTables, AccountUser, Audit, Db, Send, Tx } from './types.js'

/**
 * Marks an account deleted and signs it out everywhere. Nothing else is removed, so `restoreAccount`
 * can bring it back until it is erased.
 *
 * It runs in one transaction with the user row locked, in this order: `refuse`, `beforeWrite`, set
 * `deletedAt`, delete the session rows, `revoke`, `audit`. A throw from any hook undoes all of it.
 * An account that is already deleted, or does not exist, returns `{ deleted: false }` and nothing runs.
 *
 * The email goes out after the transaction commits, and only when the person deleted their own account
 * (`actorId === userId`). A failed send never undoes the delete.
 */
export async function softDeleteAccount(
  db: Db,
  tables: AccountTables,
  input: {
    actorId: string
    userId: string
    now: Date
    /** Throw to refuse the delete. */
    refuse?: (tx: Tx, user: AccountUser) => Promise<void>
    /** Work that must happen before the account is marked, such as stopping a subscription renewing. */
    beforeWrite?: (tx: Tx, user: AccountUser) => Promise<void>
    /** Remove other ways in: API tokens, OAuth grants. Session rows are already gone by now. */
    revoke?: (tx: Tx, userId: string) => Promise<void>
    audit?: Audit
    email?: { send: Send; appName: string; supportEmail: string }
  },
): Promise<{ deleted: boolean }> {
  const { actorId, userId, now } = input
  const self = actorId === userId

  const deletedUser = await db.transaction(async (tx) => {
    const user = await lockUser(tx, tables, userId)
    if (!user || user.deletedAt) return null

    await input.refuse?.(tx, user)
    await input.beforeWrite?.(tx, user)
    await setDeletedAt(tx, tables, userId, now)
    await tx.delete(tables.sessions.table).where(eq(tables.sessions.userId, userId))
    await input.revoke?.(tx, userId)
    await input.audit?.(tx, { action: 'account.delete', actorId, userId, self })
    return user
  })
  if (!deletedUser) return { deleted: false }

  if (input.email && self) {
    const { send, appName, supportEmail } = input.email
    const mail = accountDeletedEmail({ appName, supportEmail, deletedAt: now, eraseAfter: eraseAfter(now) })
    try {
      await send({ to: deletedUser.email, ...mail })
    } catch {
      // The account is deleted whether or not the email got out.
    }
  }
  return { deleted: true }
}

/**
 * Brings back an account that was deleted and not yet erased. Sessions are not restored; the person
 * signs in again. A live or unknown account returns `{ restored: false }`.
 *
 * It takes the same row lock the erase takes, so a restore and an erase of one account cannot overlap.
 */
export async function restoreAccount(
  db: Db,
  tables: AccountTables,
  input: { actorId: string; userId: string; audit?: Audit },
): Promise<{ restored: boolean }> {
  const { actorId, userId } = input
  return db.transaction(async (tx) => {
    const user = await lockUser(tx, tables, userId)
    if (!user?.deletedAt) return { restored: false }

    await setDeletedAt(tx, tables, userId, null)
    await input.audit?.(tx, { action: 'account.restore', actorId, userId, deletedAt: user.deletedAt })
    return { restored: true }
  })
}
