import { and, asc, eq, isNotNull, lt, sql } from 'drizzle-orm'

import { lockUser } from './internal.js'
import type { AccountTables, AccountUser, Audit, Db, Tx } from './types.js'
import { ERASE_AFTER_DAYS, eraseAfter, eraseCutoff } from './window.js'

export type EraseResult =
  | { outcome: 'erased'; userId: string; deletedAt: Date; recipient: { email: string; name: string } }
  /** `reason` is `gone`, `live`, `in_window`, or whatever your `skip` hook returned. */
  | { outcome: 'skipped'; userId: string; reason: string }
  | { outcome: 'refused'; userId: string; reason: string }

/** Your side of an erase. Every hook runs inside the erase's transaction, with the user row locked. */
export interface EraseHooks {
  /** Return a reason to leave this account for a later run, or null to carry on. */
  skip?: (tx: Tx, user: AccountUser) => Promise<string | null>
  /** Return a reason this account must not be erased until a person has looked, or null to carry on. */
  refuse?: (tx: Tx, user: AccountUser) => Promise<string | null>
  /** Work that must happen before any row goes. */
  beforeErase?: (tx: Tx, user: AccountUser) => Promise<void>
  /** Your ordered deletes and scrubs: everything that belongs to the user except the user row itself. */
  eraseRows: (tx: Tx, user: AccountUser) => Promise<void>
  audit?: Audit
}

export interface SweepReport {
  dryRun: boolean
  /** Accounts erased. In a dry run, the accounts that would have been. */
  erased: string[]
  skipped: { userId: string; reason: string }[]
  refused: { userId: string; reason: string }[]
  failed: { userId: string; error: string }[]
}

// Waiting on a lock means a delete or restore of the same account is in flight; give up and let the
// next run try again rather than queue behind it.
const LOCK_TIMEOUT = '5s'
const STATEMENT_TIMEOUT = '60s'

/**
 * Erases one account for good, if it was deleted more than `ERASE_AFTER_DAYS` ago.
 *
 * One transaction: lock the user row, check `deletedAt` again with the lock held, then `skip`,
 * `refuse`, `beforeErase`, `eraseRows`, delete the user's session rows and the user row, `audit`.
 * A throw anywhere undoes all of it. `restoreAccount` takes the same lock, so whichever of the two
 * gets there first finishes before the other looks.
 *
 * The result carries the email address and name the account had, so you can send
 * `accountErasedEmail` after it returns.
 */
export function eraseAccount(
  db: Db,
  tables: AccountTables,
  input: { userId: string; now: Date } & EraseHooks,
): Promise<EraseResult> {
  return eraseOne(db, tables, input, false)
}

function eraseOne(
  db: Db,
  tables: AccountTables,
  input: { userId: string; now: Date } & EraseHooks,
  dryRun: boolean,
): Promise<EraseResult> {
  const { userId, now } = input
  return db.transaction(async (tx): Promise<EraseResult> => {
    await tx.execute(sql.raw(`set local lock_timeout = '${LOCK_TIMEOUT}'`))
    await tx.execute(sql.raw(`set local statement_timeout = '${STATEMENT_TIMEOUT}'`))

    const user = await lockUser(tx, tables, userId)
    if (!user) return { outcome: 'skipped', userId, reason: 'gone' }
    if (!user.deletedAt) return { outcome: 'skipped', userId, reason: 'live' }
    if (now.getTime() <= eraseAfter(user.deletedAt).getTime()) return { outcome: 'skipped', userId, reason: 'in_window' }

    const skip = await input.skip?.(tx, user)
    if (skip) return { outcome: 'skipped', userId, reason: skip }
    const refuse = await input.refuse?.(tx, user)
    if (refuse) return { outcome: 'refused', userId, reason: refuse }

    if (!dryRun) {
      await input.beforeErase?.(tx, user)
      await input.eraseRows(tx, user)
      await tx.delete(tables.sessions.table).where(eq(tables.sessions.userId, userId))
      await tx.delete(tables.users.table).where(eq(tables.users.id, userId))
      await input.audit?.(tx, { action: 'account.erase', userId, deletedAt: user.deletedAt })
    }
    return {
      outcome: 'erased',
      userId,
      deletedAt: user.deletedAt,
      recipient: { email: user.email, name: user.name },
    }
  })
}

/** Accounts deleted more than `ERASE_AFTER_DAYS` before `now`, longest-deleted first. */
export async function listErasableAccounts(
  db: Db,
  tables: AccountTables,
  now: Date,
): Promise<{ id: string; deletedAt: Date }[]> {
  const { users } = tables
  const rows = await db
    .select({ id: users.id, deletedAt: users.deletedAt })
    .from(users.table)
    .where(and(isNotNull(users.deletedAt), lt(users.deletedAt, eraseCutoff(now))))
    .orderBy(asc(users.deletedAt), asc(users.id))
  return rows.map((row) => ({ id: row.id as string, deletedAt: row.deletedAt as Date }))
}

/**
 * Erases every account whose wait is over, one transaction each.
 *
 * It is a dry run unless you pass `dryRun: false`. A dry run locks each account and runs your `skip`
 * and `refuse` hooks, so its report is what a real run would do, but it writes nothing.
 * One account failing never stops the rest. A failure is reported by the error's name, never its
 * message, because messages can quote the rows involved. Lines sent to `onLine` carry user ids only.
 */
export async function sweepDeletedAccounts(
  db: Db,
  tables: AccountTables,
  input: { now: Date; dryRun?: boolean; onLine?: (line: string) => void } & EraseHooks,
): Promise<SweepReport> {
  const { now, onLine, dryRun = true, ...hooks } = input
  const report: SweepReport = { dryRun, erased: [], skipped: [], refused: [], failed: [] }
  const say = (line: string) => onLine?.(`erase${dryRun ? ' (dry run)' : ''}: ${line}`)

  const due = await listErasableAccounts(db, tables, now)
  say(`${due.length} deleted more than ${ERASE_AFTER_DAYS} days ago`)

  for (const { id: userId } of due) {
    try {
      const result = await eraseOne(db, tables, { userId, now, ...hooks }, dryRun)
      if (result.outcome === 'erased') {
        report.erased.push(userId)
        say(`${dryRun ? 'would erase' : 'erased'} ${userId}`)
      } else {
        report[result.outcome].push({ userId, reason: result.reason })
        say(`${result.outcome} ${userId}: ${result.reason}`)
      }
    } catch (error) {
      const name = error instanceof Error ? error.name : 'UnknownError'
      report.failed.push({ userId, error: name })
      say(`failed ${userId}: ${name}`)
    }
  }

  say(
    `${report.erased.length} ${dryRun ? 'would be erased' : 'erased'}, ${report.skipped.length} skipped, ` +
      `${report.refused.length} refused, ${report.failed.length} failed`,
  )
  return report
}

/**
 * Runs `job` only if no other server is running one under the same `lockKey`. Pick any integer and
 * use it nowhere else.
 *
 * The lock is a Postgres advisory lock held by an open transaction, so it is released when the job
 * ends, throws, or the server dies. That transaction keeps one connection busy for as long as the job
 * runs: the pool needs room for at least two, and a database that kills idle transactions
 * (`idle_in_transaction_session_timeout`) must allow for the job's length.
 */
export function withEraseLock<T>(
  db: Db,
  lockKey: number,
  job: () => Promise<T>,
): Promise<{ ran: true; value: T } | { ran: false }> {
  if (!Number.isSafeInteger(lockKey)) throw new Error('coat-check: lockKey must be an integer')
  return db.transaction(async (tx) => {
    const [row] = await tx
      .select({ locked: sql<boolean>`pg_try_advisory_xact_lock(${lockKey}::bigint)` })
      .from(sql`(select 1) as one`)
    if (row?.locked !== true) return { ran: false as const }
    return { ran: true as const, value: await job() }
  })
}
