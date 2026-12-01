# coat-check

The account pieces Apple's App Review asks every app with sign-in to have: a way to delete your account
inside the app, a server that really erases it, and public privacy and support pages. It is a Swift
package for the phone and an npm package for a Next.js + better-auth + Drizzle server, drawn from two
apps that needed the same things.

> Status: pre-release. There is no `v0.1.0` tag yet, so the install lines below will not resolve until
> there is one.

## What it covers

| Apple asks for | What coat-check gives you |
|---|---|
| Account deletion inside the app (guideline 5.1.1(v)) | `DeleteAccountSheet` on the phone, `softDeleteAccount` on the server |
| Deletion that actually removes the data | `eraseAccount` and a daily sweep, 30 days after the delete |
| A deleted account that cannot sign back in | `refuseDeletedAccount`, a better-auth session hook |
| Telling the person what happened | `accountDeletedEmail`, `accountErasedEmail` (plain text; you send them) |
| A privacy policy URL and a support URL that open without signing in | `PublicPage` parts and `PUBLIC_ACCOUNT_PATHS`, plus `AccountLinkRows` on the phone |
| A privacy manifest | `Templates/PrivacyInfo.xcprivacy` |
| A demo account the reviewer can sign in to | `seedDemoAccount` |
| Not forgetting any of it at release time | `Templates/release-checklist.md` |

## What it does not cover

- **In-app purchase.** If you sell digital goods or subscriptions, StoreKit, restore purchases and the
  subscription wording are yours. coat-check only gives you a hook to stop a subscription renewing
  when an account is deleted.
- **Sign in with Apple.** If you offer other third-party sign-ins you may need to offer it, and when an
  account that used it is deleted you must revoke its Apple token. Neither is here.
- Your privacy policy's words, your App Privacy answers, age rating, export compliance answers.

## One rule

coat-check never owns your tables. You pass in your own Drizzle tables and your own ordered deletes.
It needs a users table with `id`, `email`, `name` and a nullable `deletedAt` timestamp, and a sessions
table with a `userId`.

## Install

Swift Package Manager, in `Package.swift`:

```swift
.package(url: "https://github.com/andlum/coat-check.git", from: "0.1.0")
```

Then add `CoatCheck` to your target. It needs iOS 18 or macOS 15.

pnpm, from the git tag (the package is not on npm):

```bash
pnpm add "github:andlum/coat-check#v0.1.0&path:/packages/web"
```

The package builds itself on install, so pnpm must be allowed to run its `prepare` script. It expects
`better-auth` 1.7.14 or newer below 1.8 and `drizzle-orm` 0.45.2 or newer, and works on both
`drizzle-orm/postgres-js` and `drizzle-orm/node-postgres`. `next` and `react` are only needed for
`@andlum/coat-check/next`.

## Use

Every example shares this:

```ts
import type { AccountTables } from '@andlum/coat-check'
import { sessions, users } from './schema'

export const tables: AccountTables = {
  users: { table: users, id: users.id, email: users.email, name: users.name, deletedAt: users.deletedAt },
  sessions: { table: sessions, userId: sessions.userId },
}
```

### Refuse sign-in for a deleted account

```ts
import { deletedAtUserField, refuseDeletedAccount } from '@andlum/coat-check'

const refuse = refuseDeletedAccount(db, tables)

export const auth = betterAuth({
  user: { additionalFields: { deletedAt: deletedAtUserField } },
  databaseHooks: {
    session: { create: { before: async (session) => { await refuse(session) } } },
  },
})
```

The refusal is a 403 whose code is `ACCOUNT_DELETED_CODE`, so the phone can show its own message.

### Delete an account

```ts
import { softDeleteAccount } from '@andlum/coat-check'

await softDeleteAccount(db, tables, {
  actorId: session.user.id,
  userId: session.user.id,
  now: new Date(),
  email: { send, appName: 'Example', supportEmail: 'help@example.com' },
})
```

This marks the account deleted and removes its sessions in one transaction. Nothing else is touched
yet, so `restoreAccount(db, tables, { actorId, userId })` can bring it back during the 30 days.

### Erase accounts after 30 days

```ts
import { scheduleDailyErase, sweepDeletedAccounts, withEraseLock } from '@andlum/coat-check'

scheduleDailyErase({
  at: { hour: 4, minute: 15 }, // UTC
  deadlineMs: 60 * 60_000,
  run: () =>
    withEraseLock(db, 4_815_162, () =>
      sweepDeletedAccounts(db, tables, {
        now: new Date(),
        dryRun: false,
        eraseRows: async (tx, user) => {
          await tx.delete(notes).where(eq(notes.userId, user.id))
        },
      }),
    ),
})
```

`eraseRows` is where your own deletes go, in your own order. coat-check locks the user row, checks
again that the 30 days have passed, runs your deletes, then deletes the user row. A sweep is a dry run
unless you pass `dryRun: false`.

### Prove no table was forgotten

```ts
import { rulesWithoutReason, unclassifiedTables, unknownTables } from '@andlum/coat-check/testing'
import * as schema from './schema'

const rules = {
  users: { action: 'erase', reason: 'the account itself' },
  notes: { action: 'erase', reason: 'written by the person' },
  invoices: { action: 'keep', reason: 'tax records, held seven years' },
  members: { action: 'scrub', reason: "other people's expenses name this row" },
} as const

test('every table has an erase rule', () => {
  expect(unclassifiedTables(schema, rules)).toEqual([])
  expect(unknownTables(schema, rules)).toEqual([])
  expect(rulesWithoutReason(rules)).toEqual([])
})
```

A new table with no rule fails the test, so nobody adds one without deciding what erasing means for it.

### Public privacy and support pages

```tsx
import { PublicPage, PublicSection, PublicText, SupportContact } from '@andlum/coat-check/next'

export default function Privacy() {
  return (
    <PublicPage title="Privacy" lead="What Example keeps, and how to remove it.">
      <PublicSection title="Deleting your account">
        <PublicText>Delete your account in the app under Settings. It is erased 30 days later.</PublicText>
        <SupportContact email="help@example.com" />
      </PublicSection>
    </PublicPage>
  )
}
```

The parts carry structure and no styling; each takes `className`. Let `PUBLIC_ACCOUNT_PATHS`
(`/privacy`, `/support`) through whatever redirects signed-out visitors to sign-in.

### A demo account for App Review

```ts
import { seedDemoAccount } from '@andlum/coat-check'

await seedDemoAccount(db, tables, {
  email: 'reviewer@example.com',
  now: new Date(),
  isEmpty: async (tx, userId) => (await tx.$count(notes, eq(notes.userId, userId))) === 0,
  seed: async (tx, userId) => {
    await tx.insert(notes).values({ userId, body: 'Welcome' })
  },
})
```

It fills an account that already exists and is empty. It refuses to seed over real data and never
creates the user.

### The delete sheet on the phone

```swift
import CoatCheck

.sheet(isPresented: $confirmingDelete) {
    DeleteAccountSheet(
        copy: .standard(appName: "Example", mentionsSubscription: false),
        style: style,
        keepStyle: SecondaryButton(),   // your app's own ButtonStyle types
        destroyStyle: DangerButton(),
        online: network.isOnline,
        delete: {
            await runAccountDelete(
                delete: { try await api.deleteAccount() },
                signOut: { await session.signOut() }
            )
        }
    )
}
```

Keep is the first button and delete the second. The sheet stays open with an error line if the delete
fails, and cannot be swiped away while it is running. `AccountLinkRows(privacy:support:style:)` gives
you the two links Apple expects to find in the app.

## Templates

Copy these into your app and edit them; they are starting points, not law.

- `Templates/PrivacyInfo.xcprivacy`: a privacy manifest for an app that collects a name, an email
  address and a user ID, with comments saying what to add or remove.
- `Templates/release-checklist.md`: the account checks to run before each submission.

## Develop

```bash
swift test
```

```bash
cd packages/web && pnpm install && pnpm test
```

The web tests need a Postgres database they are free to wipe. Point `COAT_CHECK_TEST_DATABASE_URL` at
it; see `packages/web/.env.example`. Every database test runs on both drivers.

## Licence

MIT. See `LICENSE`.
