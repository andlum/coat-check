import { eq } from 'drizzle-orm'
import { afterAll, beforeEach, describe, expect, it } from 'vitest'

import { ERASE_AFTER_DAYS, restoreAccount, softDeleteAccount, type Send } from '../src/index.js'
import { drivers } from './drivers.js'
import { addSession, addUser, audit, auditLog, resetSchema, sessions, tables, users } from './schema.js'

const now = new Date('2026-06-01T12:00:00Z')

describe.each(drivers)('soft delete on $name', ({ open }) => {
  const { db, close } = open()
  beforeEach(async () => {
    await resetSchema(db)
    await addUser(db, { id: 'ann', email: 'ann@example.com' })
    await addUser(db, { id: 'bob' })
    await addSession(db, 'ann', 'ann-phone')
    await addSession(db, 'ann', 'ann-laptop')
    await addSession(db, 'bob', 'bob-phone')
  })
  afterAll(close)

  const deletedAt = async (id: string) =>
    (await db.select({ at: users.deletedAt }).from(users).where(eq(users.id, id)))[0]?.at
  const sessionTokens = async () => (await db.select().from(sessions)).map((s) => s.token).sort()
  const auditRows = async () =>
    (await db.select().from(auditLog)).map(({ action, userId, actorId }) => ({ action, userId, actorId }))

  it('is 30 days', () => {
    expect(ERASE_AFTER_DAYS).toBe(30)
  })

  describe('softDeleteAccount', () => {
    it('marks the account, removes only its sessions, and audits it', async () => {
      const result = await softDeleteAccount(db, tables, { actorId: 'ann', userId: 'ann', now, audit })

      expect(result).toEqual({ deleted: true })
      expect(await deletedAt('ann')).toEqual(now)
      expect(await deletedAt('bob')).toBeNull()
      expect(await sessionTokens()).toEqual(['bob-phone'])
      expect(await auditRows()).toEqual([{ action: 'account.delete', userId: 'ann', actorId: 'ann' }])
    })

    it('runs the hooks in order: refuse, beforeWrite, revoke, audit', async () => {
      const calls: string[] = []
      await softDeleteAccount(db, tables, {
        actorId: 'admin',
        userId: 'ann',
        now,
        refuse: async (tx, user) => {
          calls.push(`refuse ${user.email}`)
        },
        beforeWrite: async (tx) => {
          const [row] = await tx.select({ at: users.deletedAt }).from(users).where(eq(users.id, 'ann'))
          calls.push(`beforeWrite deleted=${row?.at != null}`)
        },
        revoke: async (tx, userId) => {
          const left = await tx.select().from(sessions).where(eq(sessions.userId, userId))
          calls.push(`revoke sessions=${left.length}`)
        },
        audit: async (tx, event) => {
          calls.push(`audit ${event.action} self=${'self' in event && event.self}`)
        },
      })

      expect(calls).toEqual([
        'refuse ann@example.com',
        'beforeWrite deleted=false',
        'revoke sessions=0',
        'audit account.delete self=false',
      ])
    })

    it('does nothing to an account that is already deleted', async () => {
      const first = new Date('2026-05-01T00:00:00Z')
      await softDeleteAccount(db, tables, { actorId: 'ann', userId: 'ann', now: first })
      await addSession(db, 'ann', 'ann-stray')
      const calls: string[] = []
      const sent: string[] = []

      const result = await softDeleteAccount(db, tables, {
        actorId: 'ann',
        userId: 'ann',
        now,
        refuse: async () => void calls.push('refuse'),
        beforeWrite: async () => void calls.push('beforeWrite'),
        revoke: async () => void calls.push('revoke'),
        audit: async () => void calls.push('audit'),
        email: { send: async (mail) => void sent.push(mail.to), appName: 'Example', supportEmail: 'help@example.com' },
      })

      expect(result).toEqual({ deleted: false })
      expect(calls).toEqual([])
      expect(sent).toEqual([])
      expect(await deletedAt('ann')).toEqual(first)
      expect(await sessionTokens()).toContain('ann-stray')
    })

    it('does nothing for a user that does not exist', async () => {
      expect(await softDeleteAccount(db, tables, { actorId: 'x', userId: 'nobody', now })).toEqual({ deleted: false })
    })

    it('writes nothing when refuse throws', async () => {
      const attempt = softDeleteAccount(db, tables, {
        actorId: 'ann',
        userId: 'ann',
        now,
        refuse: async () => {
          throw new Error('owns a shared household')
        },
        audit,
      })

      await expect(attempt).rejects.toThrow('owns a shared household')
      expect(await deletedAt('ann')).toBeNull()
      expect(await sessionTokens()).toEqual(['ann-laptop', 'ann-phone', 'bob-phone'])
      expect(await auditRows()).toEqual([])
    })

    it('undoes everything when a later hook throws', async () => {
      const sent: string[] = []
      const attempt = softDeleteAccount(db, tables, {
        actorId: 'ann',
        userId: 'ann',
        now,
        revoke: async () => {
          throw new Error('token store down')
        },
        email: { send: async (mail) => void sent.push(mail.to), appName: 'Example', supportEmail: 'help@example.com' },
      })

      await expect(attempt).rejects.toThrow('token store down')
      expect(await deletedAt('ann')).toBeNull()
      expect(await sessionTokens()).toEqual(['ann-laptop', 'ann-phone', 'bob-phone'])
      expect(sent).toEqual([])
    })

    it('emails the person after the delete has committed', async () => {
      const sent: Parameters<Send>[0][] = []
      let committedWhenSent = false
      await softDeleteAccount(db, tables, {
        actorId: 'ann',
        userId: 'ann',
        now,
        email: {
          appName: 'Example',
          supportEmail: 'help@example.com',
          send: async (mail) => {
            // A second connection sees the delete only once it has committed.
            committedWhenSent = (await deletedAt('ann')) != null
            sent.push(mail)
          },
        },
      })

      expect(committedWhenSent).toBe(true)
      expect(sent).toHaveLength(1)
      expect(sent[0]?.to).toBe('ann@example.com')
      expect(sent[0]?.subject).toBe('Your Example account was deleted')
      expect(sent[0]?.text).toContain('Until 1 July 2026')
    })

    it('sends no email when someone else deletes the account', async () => {
      const sent: string[] = []
      const result = await softDeleteAccount(db, tables, {
        actorId: 'admin',
        userId: 'ann',
        now,
        email: { send: async (mail) => void sent.push(mail.to), appName: 'Example', supportEmail: 'help@example.com' },
      })

      expect(result).toEqual({ deleted: true })
      expect(sent).toEqual([])
    })

    it('stays deleted when the email fails to send', async () => {
      const result = await softDeleteAccount(db, tables, {
        actorId: 'ann',
        userId: 'ann',
        now,
        email: {
          appName: 'Example',
          supportEmail: 'help@example.com',
          send: async () => {
            throw new Error('smtp down')
          },
        },
      })

      expect(result).toEqual({ deleted: true })
      expect(await deletedAt('ann')).toEqual(now)
    })

    it('lets only one of two simultaneous deletes win', async () => {
      const results = await Promise.all([
        softDeleteAccount(db, tables, { actorId: 'ann', userId: 'ann', now, audit }),
        softDeleteAccount(db, tables, { actorId: 'ann', userId: 'ann', now, audit }),
      ])

      expect(results.map((r) => r.deleted).sort()).toEqual([false, true])
      expect(await auditRows()).toHaveLength(1)
    })
  })

  describe('restoreAccount', () => {
    it('clears the mark and audits it with the time it had been deleted', async () => {
      await softDeleteAccount(db, tables, { actorId: 'ann', userId: 'ann', now })
      const events: unknown[] = []

      const result = await restoreAccount(db, tables, {
        actorId: 'admin',
        userId: 'ann',
        audit: async (tx, event) => {
          await audit(tx, event)
          events.push(event)
        },
      })

      expect(result).toEqual({ restored: true })
      expect(await deletedAt('ann')).toBeNull()
      expect(events).toEqual([{ action: 'account.restore', actorId: 'admin', userId: 'ann', deletedAt: now }])
      expect(await auditRows()).toEqual([{ action: 'account.restore', userId: 'ann', actorId: 'admin' }])
    })

    it('does not bring sessions back', async () => {
      await softDeleteAccount(db, tables, { actorId: 'ann', userId: 'ann', now })
      await restoreAccount(db, tables, { actorId: 'admin', userId: 'ann' })
      expect(await sessionTokens()).toEqual(['bob-phone'])
    })

    it('does nothing to a live account or an unknown one', async () => {
      expect(await restoreAccount(db, tables, { actorId: 'admin', userId: 'bob', audit })).toEqual({ restored: false })
      expect(await restoreAccount(db, tables, { actorId: 'admin', userId: 'nobody', audit })).toEqual({ restored: false })
      expect(await auditRows()).toEqual([])
    })
  })
})
