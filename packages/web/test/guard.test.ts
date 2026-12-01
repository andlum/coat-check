import { betterAuth } from 'better-auth'
import { drizzleAdapter } from 'better-auth/adapters/drizzle'
import { APIError } from 'better-auth/api'
import { eq } from 'drizzle-orm'
import { afterAll, beforeEach, describe, expect, it } from 'vitest'

import { ACCOUNT_DELETED_CODE, deletedAtUserField, refuseDeletedAccount } from '../src/index.js'
import { drivers } from './drivers.js'
import { accounts, addUser, resetSchema, sessions, tables, users, verifications } from './schema.js'

describe.each(drivers)('sign-in guard on $name', ({ open }) => {
  const { db, close } = open()
  beforeEach(() => resetSchema(db))
  afterAll(close)

  const refuse = refuseDeletedAccount(db, tables)

  it('lets a live account through', async () => {
    await addUser(db, { id: 'live' })
    await expect(refuse({ userId: 'live' })).resolves.toBeUndefined()
  })

  it('refuses a deleted account with a 403 whose code is ACCOUNT_DELETED', async () => {
    await addUser(db, { id: 'gone', deletedAt: new Date('2026-01-01T00:00:00Z') })
    const error = await refuse({ userId: 'gone' }).catch((e: unknown) => e)
    expect(error).toBeInstanceOf(APIError)
    expect((error as APIError).status).toBe('FORBIDDEN')
    expect((error as APIError).statusCode).toBe(403)
    expect((error as APIError).body?.code).toBe(ACCOUNT_DELETED_CODE)
  })

  it('leaves an unknown user to better-auth', async () => {
    await expect(refuse({ userId: 'nobody' })).resolves.toBeUndefined()
  })

  describe('wired into better-auth', () => {
    const auth = betterAuth({
      baseURL: 'http://localhost:3000',
      secret: 'a-secret-only-these-tests-use-0123456789',
      database: drizzleAdapter(db, {
        provider: 'pg',
        schema: { user: users, session: sessions, account: accounts, verification: verifications },
      }),
      emailAndPassword: { enabled: true },
      user: { additionalFields: { deletedAt: deletedAtUserField } },
      databaseHooks: {
        session: {
          create: {
            before: async (session) => {
              await refuse(session)
            },
          },
        },
      },
    })
    const person = { email: 'person@example.com', password: 'correct horse battery staple', name: 'Person' }

    it('signs a live account in', async () => {
      await auth.api.signUpEmail({ body: person })
      const result = await auth.api.signInEmail({ body: { email: person.email, password: person.password } })
      expect(result.token).toBeTruthy()
    })

    it('refuses sign-in once the account is deleted, and creates no session', async () => {
      const { user } = await auth.api.signUpEmail({ body: person })
      await db.delete(sessions).where(eq(sessions.userId, user.id))
      await db.update(users).set({ deletedAt: new Date() }).where(eq(users.id, user.id))

      const error = await auth.api
        .signInEmail({ body: { email: person.email, password: person.password } })
        .catch((e: unknown) => e)
      expect(error).toBeInstanceOf(APIError)
      expect((error as APIError).statusCode).toBe(403)
      expect((error as APIError).body?.code).toBe(ACCOUNT_DELETED_CODE)
      expect(await db.select().from(sessions).where(eq(sessions.userId, user.id))).toEqual([])
    })
  })
})
