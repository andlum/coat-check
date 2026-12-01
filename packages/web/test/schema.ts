import { sql } from 'drizzle-orm'
import { boolean, integer, pgTable, text, timestamp } from 'drizzle-orm/pg-core'

import type { AccountTables, Audit, Db } from '../src/index.js'

const at = (name: string) => timestamp(name, { withTimezone: true })

// The four tables better-auth needs, with a nullable `deleted_at` added to users.
export const users = pgTable('users', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  email: text('email').notNull().unique(),
  emailVerified: boolean('email_verified').notNull().default(false),
  image: text('image'),
  createdAt: at('created_at').notNull().defaultNow(),
  updatedAt: at('updated_at').notNull().defaultNow(),
  deletedAt: at('deleted_at'),
})

export const sessions = pgTable('sessions', {
  id: text('id').primaryKey(),
  userId: text('user_id')
    .notNull()
    .references(() => users.id),
  token: text('token').notNull().unique(),
  expiresAt: at('expires_at').notNull(),
  ipAddress: text('ip_address'),
  userAgent: text('user_agent'),
  createdAt: at('created_at').notNull().defaultNow(),
  updatedAt: at('updated_at').notNull().defaultNow(),
})

export const accounts = pgTable('accounts', {
  id: text('id').primaryKey(),
  userId: text('user_id')
    .notNull()
    .references(() => users.id),
  accountId: text('account_id').notNull(),
  providerId: text('provider_id').notNull(),
  accessToken: text('access_token'),
  refreshToken: text('refresh_token'),
  idToken: text('id_token'),
  accessTokenExpiresAt: at('access_token_expires_at'),
  refreshTokenExpiresAt: at('refresh_token_expires_at'),
  scope: text('scope'),
  password: text('password'),
  createdAt: at('created_at').notNull().defaultNow(),
  updatedAt: at('updated_at').notNull().defaultNow(),
})

export const verifications = pgTable('verifications', {
  id: text('id').primaryKey(),
  identifier: text('identifier').notNull(),
  value: text('value').notNull(),
  expiresAt: at('expires_at').notNull(),
  createdAt: at('created_at').notNull().defaultNow(),
  updatedAt: at('updated_at').notNull().defaultNow(),
})

// App tables, one for each thing erasing can mean.
/** Rows the person wrote. Erased with them. */
export const notes = pgTable('notes', {
  id: integer('id').primaryKey().generatedAlwaysAsIdentity(),
  userId: text('user_id')
    .notNull()
    .references(() => users.id),
  body: text('body').notNull(),
})

/** A row other people's records point at. Kept, with the person scrubbed out of it. */
export const members = pgTable('members', {
  id: integer('id').primaryKey().generatedAlwaysAsIdentity(),
  authUserId: text('auth_user_id'),
  displayName: text('display_name').notNull(),
})

/** What the test apps' `audit` hook writes to. */
export const auditLog = pgTable('audit_log', {
  id: integer('id').primaryKey().generatedAlwaysAsIdentity(),
  action: text('action').notNull(),
  userId: text('user_id').notNull(),
  actorId: text('actor_id'),
})

export const tables: AccountTables = {
  users: { table: users, id: users.id, email: users.email, name: users.name, deletedAt: users.deletedAt },
  sessions: { table: sessions, userId: sessions.userId },
}

/** Drops and recreates every test table. The test database holds nothing else. */
export async function resetSchema(db: Db): Promise<void> {
  await db.execute(sql`drop table if exists audit_log, members, notes, verifications, accounts, sessions, users cascade`)
  await db.execute(sql`
    create table users (
      id text primary key, name text not null, email text not null unique,
      email_verified boolean not null default false, image text,
      created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
      deleted_at timestamptz
    )`)
  await db.execute(sql`
    create table sessions (
      id text primary key, user_id text not null references users(id), token text not null unique,
      expires_at timestamptz not null, ip_address text, user_agent text,
      created_at timestamptz not null default now(), updated_at timestamptz not null default now()
    )`)
  await db.execute(sql`
    create table accounts (
      id text primary key, user_id text not null references users(id), account_id text not null,
      provider_id text not null, access_token text, refresh_token text, id_token text,
      access_token_expires_at timestamptz, refresh_token_expires_at timestamptz, scope text, password text,
      created_at timestamptz not null default now(), updated_at timestamptz not null default now()
    )`)
  await db.execute(sql`
    create table verifications (
      id text primary key, identifier text not null, value text not null, expires_at timestamptz not null,
      created_at timestamptz not null default now(), updated_at timestamptz not null default now()
    )`)
  await db.execute(sql`
    create table notes (
      id integer primary key generated always as identity, user_id text not null references users(id),
      body text not null
    )`)
  await db.execute(sql`
    create table members (
      id integer primary key generated always as identity, auth_user_id text, display_name text not null
    )`)
  await db.execute(sql`
    create table audit_log (
      id integer primary key generated always as identity, action text not null, user_id text not null,
      actor_id text
    )`)
}

export async function addUser(
  db: Db,
  user: { id: string; email?: string; name?: string; deletedAt?: Date | null },
): Promise<void> {
  await db.insert(users).values({
    id: user.id,
    email: user.email ?? `${user.id}@example.com`,
    name: user.name ?? user.id,
    deletedAt: user.deletedAt ?? null,
  })
}

export async function addSession(db: Db, userId: string, token: string): Promise<void> {
  await db.insert(sessions).values({ id: token, userId, token, expiresAt: new Date('2999-01-01T00:00:00Z') })
}

/** An `audit` hook that writes to `audit_log` in the caller's transaction. */
export const audit: Audit = async (tx, event) => {
  await tx.insert(auditLog).values({
    action: event.action,
    userId: event.userId,
    actorId: 'actorId' in event ? event.actorId : null,
  })
}
