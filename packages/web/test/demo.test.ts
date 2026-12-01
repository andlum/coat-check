import { eq } from 'drizzle-orm'
import { afterAll, beforeEach, describe, expect, it } from 'vitest'

import { seedDemoAccount, type Tx } from '../src/index.js'
import { drivers } from './drivers.js'
import { addUser, audit, auditLog, notes, resetSchema, tables, users } from './schema.js'

const now = new Date('2026-06-01T12:00:00Z')
const email = 'reviewer@example.com'

const isEmpty = async (tx: Tx, userId: string) =>
  (await tx.select().from(notes).where(eq(notes.userId, userId))).length === 0
const seed = async (tx: Tx, userId: string) => {
  await tx.insert(notes).values([
    { userId, body: 'Welcome' },
    { userId, body: 'Try deleting this account' },
  ])
}

describe.each(drivers)('seedDemoAccount on $name', ({ open }) => {
  const { db, close } = open()
  const other = open()
  afterAll(async () => {
    await close()
    await other.close()
  })

  beforeEach(async () => {
    await resetSchema(db)
    await addUser(db, { id: 'demo', email })
    await addUser(db, { id: 'bob' })
    await db.insert(notes).values({ userId: 'bob', body: 'mine' })
  })

  const notesOf = async (userId: string) =>
    (await db.select().from(notes).where(eq(notes.userId, userId)).orderBy(notes.id)).map((n) => n.body)
  const auditRows = async () => (await db.select().from(auditLog)).map((a) => [a.action, a.userId])

  it('fills the empty demo account and records it', async () => {
    const result = await seedDemoAccount(db, tables, { email, now, isEmpty, seed, audit })

    expect(result).toEqual({ userId: 'demo', seeded: true })
    expect(await notesOf('demo')).toEqual(['Welcome', 'Try deleting this account'])
    expect(await notesOf('bob')).toEqual(['mine'])
    expect(await auditRows()).toEqual([['account.demo-seed', 'demo']])
  })

  it('refuses to seed over data that is already there', async () => {
    await db.insert(notes).values({ userId: 'demo', body: 'real' })
    const result = await seedDemoAccount(db, tables, { email, now, isEmpty, seed, audit })

    expect(result).toEqual({ userId: 'demo', seeded: false })
    expect(await notesOf('demo')).toEqual(['real'])
    expect(await auditRows()).toEqual([])
  })

  it('seeds once when run twice', async () => {
    await seedDemoAccount(db, tables, { email, now, isEmpty, seed })
    const second = await seedDemoAccount(db, tables, { email, now, isEmpty, seed })

    expect(second).toEqual({ userId: 'demo', seeded: false })
    expect(await notesOf('demo')).toHaveLength(2)
  })

  it('seeds once when two servers run it at the same moment', async () => {
    const results = await Promise.all([
      seedDemoAccount(db, tables, { email, now, isEmpty, seed }),
      seedDemoAccount(other.db, tables, { email, now, isEmpty, seed }),
    ])

    expect(results.map((r) => r.seeded).sort()).toEqual([false, true])
    expect(await notesOf('demo')).toHaveLength(2)
  })

  it('throws for an unknown email and never creates the user', async () => {
    const attempt = seedDemoAccount(db, tables, { email: 'nobody@example.com', now, isEmpty, seed })

    await expect(attempt).rejects.toThrow(/no account/)
    expect(await db.select({ id: users.id }).from(users).orderBy(users.id)).toEqual([{ id: 'bob' }, { id: 'demo' }])
  })

  it('does not put the email in the error', async () => {
    const error = await seedDemoAccount(db, tables, { email: 'nobody@example.com', now, isEmpty, seed }).catch(
      (e: Error) => e,
    )
    expect(String(error)).not.toContain('@')
  })

  it('throws for a deleted demo account', async () => {
    await addUser(db, { id: 'gone', email: 'gone@example.com', deletedAt: now })
    const attempt = seedDemoAccount(db, tables, { email: 'gone@example.com', now, isEmpty, seed })

    await expect(attempt).rejects.toThrow(/deleted/)
    expect(await notesOf('gone')).toEqual([])
  })

  it('leaves nothing behind when seed throws half way', async () => {
    const attempt = seedDemoAccount(db, tables, {
      email,
      now,
      isEmpty,
      audit,
      seed: async (tx, userId) => {
        await seed(tx, userId)
        throw new Error('half way')
      },
    })

    await expect(attempt).rejects.toThrow('half way')
    expect(await notesOf('demo')).toEqual([])
    expect(await auditRows()).toEqual([])
  })
})
