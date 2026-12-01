import { foreignKey, integer, pgTable, text } from 'drizzle-orm/pg-core'
import { describe, expect, it } from 'vitest'

import {
  foreignKeysToUsers,
  rulesWithoutReason,
  schemaTableNames,
  unclassifiedTables,
  unknownTables,
  type TableRules,
} from '../src/testing.js'
import * as schema from './schema.js'

const rules: TableRules = {
  users: { action: 'erase', reason: 'the account itself' },
  sessions: { action: 'erase', reason: 'sign-ins' },
  accounts: { action: 'erase', reason: 'credentials' },
  verifications: { action: 'keep', reason: 'expire on their own, hold no user id' },
  notes: { action: 'erase', reason: 'written by the person' },
  members: { action: 'scrub', reason: "other people's records name this row" },
  audit_log: { action: 'keep', reason: 'the record that the erase happened' },
}

describe('schemaTableNames', () => {
  it('lists every table by its database name, ignoring other exports', () => {
    expect(schemaTableNames(schema)).toEqual([
      'accounts',
      'audit_log',
      'members',
      'notes',
      'sessions',
      'users',
      'verifications',
    ])
  })

  it('throws when it finds no tables, so a broken guard cannot pass', () => {
    expect(() => schemaTableNames({})).toThrow(/no Postgres tables/)
    expect(() => schemaTableNames({ helper: () => 1, name: 'users', lookalike: { id: 1 } })).toThrow(/no Postgres tables/)
  })
})

describe('unclassifiedTables', () => {
  it('is empty when every table has a rule', () => {
    expect(unclassifiedTables(schema, rules)).toEqual([])
  })

  it('names a table nobody has decided about', () => {
    const { notes: _notes, members: _members, ...fewer } = rules
    expect(unclassifiedTables(schema, fewer)).toEqual(['members', 'notes'])
  })

  it('throws rather than pass on a schema with no tables', () => {
    expect(() => unclassifiedTables({}, rules)).toThrow(/no Postgres tables/)
  })
})

describe('unknownTables', () => {
  it('is empty when every rule has a table', () => {
    expect(unknownTables(schema, rules)).toEqual([])
  })

  it('names a rule left behind by a dropped table', () => {
    expect(unknownTables(schema, { ...rules, old_drafts: { action: 'erase', reason: 'drafts' } })).toEqual(['old_drafts'])
  })

  it('throws rather than call every rule unknown on a schema with no tables', () => {
    expect(() => unknownTables({}, rules)).toThrow(/no Postgres tables/)
  })
})

describe('rulesWithoutReason', () => {
  it('names rules whose reason is empty or blank', () => {
    expect(rulesWithoutReason(rules)).toEqual([])
    expect(
      rulesWithoutReason({ ...rules, notes: { action: 'erase', reason: '' }, members: { action: 'scrub', reason: '  ' } }),
    ).toEqual(['members', 'notes'])
  })
})

describe('foreignKeysToUsers', () => {
  it('finds each foreign key to the users table and nothing else', () => {
    expect(foreignKeysToUsers(schema, schema.tables)).toEqual([
      { table: 'accounts', column: 'user_id' },
      { table: 'notes', column: 'user_id' },
      { table: 'sessions', column: 'user_id' },
    ])
  })

  it('finds foreign keys declared in the table config, and ones to other tables are left out', () => {
    const teams = pgTable('teams', { id: integer('id').primaryKey() })
    const invites = pgTable(
      'invites',
      { id: integer('id').primaryKey(), teamId: integer('team_id').references(() => teams.id), invitedBy: text('invited_by') },
      (t) => [foreignKey({ columns: [t.invitedBy], foreignColumns: [schema.users.id] })],
    )
    expect(foreignKeysToUsers({ ...schema, teams, invites }, schema.tables)).toContainEqual({
      table: 'invites',
      column: 'invited_by',
    })
    expect(foreignKeysToUsers({ teams, invites }, schema.tables)).toEqual([{ table: 'invites', column: 'invited_by' }])
  })

  it('throws on a schema with no tables', () => {
    expect(() => foreignKeysToUsers({}, schema.tables)).toThrow(/no Postgres tables/)
  })
})
