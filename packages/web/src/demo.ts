import { eq } from 'drizzle-orm'

import { lockUser } from './internal.js'
import type { AccountTables, Audit, Db, Tx } from './types.js'

/**
 * Fills the demo account App Review signs in with, so the reviewer lands on an app with something
 * in it.
 *
 * The account must already exist: this never creates a user, and an unknown email throws. It asks
 * `isEmpty` first and seeds only when the answer is yes, so it can never write over real data;
 * running it twice seeds once. A deleted account throws, since nobody can sign in to it.
 *
 * One transaction with the user row locked: two runs at once cannot both seed, and a throw from
 * `seed` leaves nothing behind.
 */
export function seedDemoAccount(
  db: Db,
  tables: AccountTables,
  input: {
    email: string
    /** The moment of the run. Pass the same value to your `seed` for any dates it writes. */
    now: Date
    /** False means the account has data in it, and the seed is refused. */
    isEmpty: (tx: Tx, userId: string) => Promise<boolean>
    seed: (tx: Tx, userId: string) => Promise<void>
    audit?: Audit
  },
): Promise<{ userId: string; seeded: boolean }> {
  const { users } = tables
  return db.transaction(async (tx) => {
    const [found] = await tx.select({ id: users.id }).from(users.table).where(eq(users.email, input.email))
    const user = found ? await lockUser(tx, tables, found.id as string) : null
    if (!user) throw new Error('coat-check: no account has the demo email; create it first')
    if (user.deletedAt) throw new Error('coat-check: the demo account is deleted; restore it first')

    if (!(await input.isEmpty(tx, user.id))) return { userId: user.id, seeded: false }

    await input.seed(tx, user.id)
    await input.audit?.(tx, { action: 'account.demo-seed', userId: user.id })
    return { userId: user.id, seeded: true }
  })
}
