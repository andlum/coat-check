import { eq, sql } from 'drizzle-orm'
import { afterAll, beforeEach, describe, expect, it } from 'vitest'

import {
  eraseAccount,
  listErasableAccounts,
  restoreAccount,
  sweepDeletedAccounts,
  withEraseLock,
  type EraseHooks,
  type Tx,
} from '../src/index.js'
import { drivers } from './drivers.js'
import { accounts, addSession, addUser, audit, auditLog, members, notes, resetSchema, tables, users } from './schema.js'

const now = new Date('2026-06-01T12:00:00Z')
const daysAgo = (days: number, extraMs = 0) => new Date(now.getTime() - days * 86_400_000 - extraMs)

/** What an app writes: delete what the person owns, scrub the row others point at. */
const eraseRows: EraseHooks['eraseRows'] = async (tx, user) => {
  await tx.delete(notes).where(eq(notes.userId, user.id))
  await tx.delete(accounts).where(eq(accounts.userId, user.id))
  await tx.update(members).set({ authUserId: null, displayName: 'Former member' }).where(eq(members.authUserId, user.id))
}

const gate = () => {
  let open!: () => void
  const opened = new Promise<void>((resolve) => (open = resolve))
  return { open, opened }
}
const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

describe.each(drivers)('erase on $name', ({ open }) => {
  const { db, close } = open()
  const other = open()
  afterAll(async () => {
    await close()
    await other.close()
  })

  beforeEach(async () => {
    await resetSchema(db)
    // ann: deleted 31 days ago, with something in every kind of table.
    await addUser(db, { id: 'ann', email: 'ann@example.com', name: 'Ann', deletedAt: daysAgo(31) })
    await db.insert(notes).values([{ userId: 'ann', body: 'one' }, { userId: 'ann', body: 'two' }])
    await db.insert(accounts).values({ id: 'ann-pw', userId: 'ann', accountId: 'ann', providerId: 'credential' })
    await db.insert(members).values({ authUserId: 'ann', displayName: 'Ann' })
    // bob: live.
    await addUser(db, { id: 'bob' })
    await db.insert(notes).values({ userId: 'bob', body: 'mine' })
    await db.insert(members).values({ authUserId: 'bob', displayName: 'Bob' })
  })

  const userIds = async () => (await db.select({ id: users.id }).from(users)).map((u) => u.id).sort()
  const noteOwners = async () => (await db.select({ userId: notes.userId }).from(notes)).map((n) => n.userId).sort()
  const memberRows = async () =>
    (await db.select().from(members).orderBy(members.id)).map((m) => [m.authUserId, m.displayName])
  const auditRows = async () => (await db.select().from(auditLog)).map((a) => [a.action, a.userId])

  describe('eraseAccount', () => {
    it('erases the account: its rows go, the shared row is scrubbed, everyone else is untouched', async () => {
      const result = await eraseAccount(db, tables, { userId: 'ann', now, eraseRows, audit })

      expect(result).toEqual({
        outcome: 'erased',
        userId: 'ann',
        deletedAt: daysAgo(31),
        recipient: { email: 'ann@example.com', name: 'Ann' },
      })
      expect(await userIds()).toEqual(['bob'])
      expect(await noteOwners()).toEqual(['bob'])
      expect(await memberRows()).toEqual([
        [null, 'Former member'],
        ['bob', 'Bob'],
      ])
      expect(await auditRows()).toEqual([['account.erase', 'ann']])
    })

    it('removes a stray session row itself', async () => {
      await addSession(db, 'ann', 'ann-stray')
      const result = await eraseAccount(db, tables, { userId: 'ann', now, eraseRows })
      expect(result.outcome).toBe('erased')
    })

    it('skips an account that is gone, live, or still inside the 30 days', async () => {
      await addUser(db, { id: 'cat', deletedAt: daysAgo(30) })
      await addUser(db, { id: 'dan', deletedAt: daysAgo(30, 1) })
      const run = (userId: string) => eraseAccount(db, tables, { userId, now, eraseRows })

      expect(await run('nobody')).toEqual({ outcome: 'skipped', userId: 'nobody', reason: 'gone' })
      expect(await run('bob')).toEqual({ outcome: 'skipped', userId: 'bob', reason: 'live' })
      expect(await run('cat')).toEqual({ outcome: 'skipped', userId: 'cat', reason: 'in_window' })
      expect((await run('dan')).outcome).toBe('erased')
      expect(await userIds()).toEqual(['ann', 'bob', 'cat'])
    })

    it('runs the hooks in order, with the user row gone by the time audit runs', async () => {
      const calls: string[] = []
      const userRows = async (tx: Tx) => (await tx.select().from(users).where(eq(users.id, 'ann'))).length
      await eraseAccount(db, tables, {
        userId: 'ann',
        now,
        skip: async (tx, user) => (calls.push(`skip ${user.email}`), null),
        refuse: async () => (calls.push('refuse'), null),
        beforeErase: async (tx) => void calls.push(`beforeErase notes=${(await tx.select().from(notes)).length}`),
        eraseRows: async (tx, user) => {
          await eraseRows(tx, user)
          calls.push(`eraseRows user=${await userRows(tx)}`)
        },
        audit: async (tx, event) => void calls.push(`audit ${event.action} user=${await userRows(tx)}`),
      })

      expect(calls).toEqual([
        'skip ann@example.com',
        'refuse',
        'beforeErase notes=3',
        'eraseRows user=1',
        'audit account.erase user=0',
      ])
    })

    it('leaves the account alone when skip or refuse gives a reason', async () => {
      const calls: string[] = []
      const rest = {
        beforeErase: async () => void calls.push('beforeErase'),
        eraseRows: async () => void calls.push('eraseRows'),
        audit: async () => void calls.push('audit'),
      }

      const skipped = await eraseAccount(db, tables, { userId: 'ann', now, ...rest, skip: async () => 'export pending' })
      const refused = await eraseAccount(db, tables, { userId: 'ann', now, ...rest, refuse: async () => 'open dispute' })

      expect(skipped).toEqual({ outcome: 'skipped', userId: 'ann', reason: 'export pending' })
      expect(refused).toEqual({ outcome: 'refused', userId: 'ann', reason: 'open dispute' })
      expect(calls).toEqual([])
      expect(await userIds()).toEqual(['ann', 'bob'])
    })

    it('undoes everything when eraseRows throws', async () => {
      const attempt = eraseAccount(db, tables, {
        userId: 'ann',
        now,
        audit,
        eraseRows: async (tx, user) => {
          await eraseRows(tx, user)
          throw new Error('half way')
        },
      })

      await expect(attempt).rejects.toThrow('half way')
      expect(await userIds()).toEqual(['ann', 'bob'])
      expect(await noteOwners()).toEqual(['ann', 'ann', 'bob'])
      expect(await memberRows()).toContainEqual(['ann', 'Ann'])
      expect(await auditRows()).toEqual([])
    })

    it('fails, and erases nothing, when eraseRows forgets a table that points at the user', async () => {
      const attempt = eraseAccount(db, tables, {
        userId: 'ann',
        now,
        eraseRows: async (tx, user) => void (await tx.delete(notes).where(eq(notes.userId, user.id))),
      })

      await expect(attempt).rejects.toThrow()
      expect(await userIds()).toEqual(['ann', 'bob'])
      expect(await noteOwners()).toEqual(['ann', 'ann', 'bob'])
    })

    it('sets lock and statement timeouts for its own transaction only', async () => {
      const setting = (on: Tx | typeof db, name: string) =>
        on
          .select({ value: sql<string>`current_setting(${name})` })
          .from(sql`(select 1) as one`)
          .then((rows) => rows[0]?.value)
      const inside: (string | undefined)[] = []
      await eraseAccount(db, tables, {
        userId: 'ann',
        now,
        eraseRows: async (tx, user) => {
          inside.push(await setting(tx, 'lock_timeout'), await setting(tx, 'statement_timeout'))
          await eraseRows(tx, user)
        },
      })

      expect(inside).toEqual(['5s', '1min'])
      expect(await setting(db, 'lock_timeout')).toBe('0')
    })

    it('loses to a restore that got there first', async () => {
      const restoring = gate()
      const restore = restoreAccount(other.db, tables, {
        actorId: 'admin',
        userId: 'ann',
        audit: async () => restoring.opened, // hold the row lock until the test lets go
      })
      await pause(150)
      const erase = eraseAccount(db, tables, { userId: 'ann', now, eraseRows })
      await pause(150)
      restoring.open()

      expect(await restore).toEqual({ restored: true })
      expect(await erase).toEqual({ outcome: 'skipped', userId: 'ann', reason: 'live' })
      expect(await userIds()).toEqual(['ann', 'bob'])
      expect(await noteOwners()).toEqual(['ann', 'ann', 'bob'])
    })

    it('makes a restore wait, then find nothing to restore', async () => {
      const erasing = gate()
      const erase = eraseAccount(db, tables, {
        userId: 'ann',
        now,
        eraseRows: async (tx, user) => {
          await erasing.opened
          await eraseRows(tx, user)
        },
      })
      await pause(150)
      const restore = restoreAccount(other.db, tables, { actorId: 'admin', userId: 'ann' })
      await pause(150)
      erasing.open()

      expect((await erase).outcome).toBe('erased')
      expect(await restore).toEqual({ restored: false })
    })
  })

  describe('listErasableAccounts', () => {
    it('lists only accounts past the 30 days, longest-deleted first', async () => {
      await addUser(db, { id: 'cat', deletedAt: daysAgo(30) })
      await addUser(db, { id: 'dan', deletedAt: daysAgo(90) })

      expect(await listErasableAccounts(db, tables, now)).toEqual([
        { id: 'dan', deletedAt: daysAgo(90) },
        { id: 'ann', deletedAt: daysAgo(31) },
      ])
    })
  })

  describe('sweepDeletedAccounts', () => {
    beforeEach(async () => {
      await addUser(db, { id: 'cat', email: 'cat@example.com', deletedAt: daysAgo(45) })
      await addUser(db, { id: 'dan', deletedAt: daysAgo(40) })
      await addUser(db, { id: 'eve', deletedAt: daysAgo(35) })
      await addUser(db, { id: 'fay', deletedAt: daysAgo(3) })
    })
    const hooks: EraseHooks = {
      skip: async (tx, user) => (user.id === 'dan' ? 'export pending' : null),
      refuse: async (tx, user) => (user.id === 'eve' ? 'open dispute' : null),
      eraseRows: async (tx, user) => {
        if (user.id === 'cat') throw new TypeError(`could not erase ${user.email}`)
        await eraseRows(tx, user)
      },
      audit,
    }

    it('is a dry run by default: it reports what would happen and writes nothing', async () => {
      const lines: string[] = []
      const report = await sweepDeletedAccounts(db, tables, { now, onLine: (line) => lines.push(line), ...hooks })

      expect(report).toEqual({
        dryRun: true,
        erased: ['cat', 'ann'],
        skipped: [{ userId: 'dan', reason: 'export pending' }],
        refused: [{ userId: 'eve', reason: 'open dispute' }],
        failed: [],
      })
      expect(await userIds()).toEqual(['ann', 'bob', 'cat', 'dan', 'eve', 'fay'])
      expect(await noteOwners()).toEqual(['ann', 'ann', 'bob'])
      expect(await auditRows()).toEqual([])
      expect(lines).toContain('erase (dry run): would erase ann')
    })

    it('erases what is due, and one failure does not stop the rest', async () => {
      const lines: string[] = []
      const report = await sweepDeletedAccounts(db, tables, {
        now,
        dryRun: false,
        onLine: (line) => lines.push(line),
        ...hooks,
      })

      expect(report).toEqual({
        dryRun: false,
        erased: ['ann'],
        skipped: [{ userId: 'dan', reason: 'export pending' }],
        refused: [{ userId: 'eve', reason: 'open dispute' }],
        failed: [{ userId: 'cat', error: 'TypeError' }],
      })
      expect(await userIds()).toEqual(['bob', 'cat', 'dan', 'eve', 'fay'])
      expect(await auditRows()).toEqual([['account.erase', 'ann']])
      expect(lines).toEqual([
        'erase: 4 deleted more than 30 days ago',
        'erase: failed cat: TypeError',
        'erase: skipped dan: export pending',
        'erase: refused eve: open dispute',
        'erase: erased ann',
        'erase: 1 erased, 1 skipped, 1 refused, 1 failed',
      ])
    })

    it('never puts an error message or an email address in the report or the lines', async () => {
      const lines: string[] = []
      const report = await sweepDeletedAccounts(db, tables, {
        now,
        dryRun: false,
        onLine: (line) => lines.push(line),
        ...hooks,
      })
      const everything = JSON.stringify(report) + lines.join('\n')

      expect(everything).not.toContain('@')
      expect(everything).not.toContain('could not erase')
    })
  })

  describe('withEraseLock', () => {
    const key = 20_261_201

    it('runs the job and hands back its value', async () => {
      expect(await withEraseLock(db, key, async () => 'done')).toEqual({ ran: true, value: 'done' })
    })

    it('does not run a second job while another server holds the lock, then frees it', async () => {
      const first = gate()
      const holding = withEraseLock(db, key, () => first.opened.then(() => 'first'))
      await pause(150)
      let ranSecond = false
      const blocked = await withEraseLock(other.db, key, async () => (ranSecond = true))

      expect(blocked).toEqual({ ran: false })
      expect(ranSecond).toBe(false)

      first.open()
      expect(await holding).toEqual({ ran: true, value: 'first' })
      expect(await withEraseLock(other.db, key, async () => 'second')).toEqual({ ran: true, value: 'second' })
    })

    it('lets jobs under different keys run together', async () => {
      const first = gate()
      const holding = withEraseLock(db, key, () => first.opened)
      await pause(150)
      expect(await withEraseLock(other.db, key + 1, async () => 'other job')).toEqual({ ran: true, value: 'other job' })
      first.open()
      await holding
    })

    it('frees the lock when the job throws', async () => {
      const failing = withEraseLock(db, key, async () => {
        throw new Error('job broke')
      })
      await expect(failing).rejects.toThrow('job broke')
      expect(await withEraseLock(other.db, key, async () => 'next')).toEqual({ ran: true, value: 'next' })
    })

    it('runs a sweep under the lock', async () => {
      const result = await withEraseLock(db, key, () =>
        sweepDeletedAccounts(db, tables, { now, dryRun: false, eraseRows }),
      )
      expect(result).toMatchObject({ ran: true, value: { erased: ['ann'] } })
    })

    it('rejects a key that is not an integer', () => {
      expect(() => withEraseLock(db, 1.5, async () => 1)).toThrow(/integer/)
    })
  })
})
