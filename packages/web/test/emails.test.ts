import { describe, expect, it } from 'vitest'

import { accountDeletedEmail, accountErasedEmail } from '../src/index.js'

describe('accountDeletedEmail', () => {
  const mail = accountDeletedEmail({
    appName: 'Example',
    supportEmail: 'help@example.com',
    deletedAt: new Date('2026-03-01T23:30:00Z'),
    eraseAfter: new Date('2026-03-31T23:30:00Z'),
  })

  it('names the app in the subject', () => {
    expect(mail.subject).toBe('Your Example account was deleted')
  })

  it('says when it was deleted, when it will be erased, and how to get it back', () => {
    expect(mail.text).toContain('deleted on 1 March 2026')
    expect(mail.text).toContain('Until 31 March 2026')
    expect(mail.text).toContain('30 days')
    expect(mail.text).toContain('help@example.com')
  })

  it('is plain text', () => {
    expect(mail.text).not.toMatch(/<[a-z]/i)
  })
})

describe('accountErasedEmail', () => {
  const mail = accountErasedEmail({ appName: 'Example', supportEmail: 'help@example.com' })

  it('says the account is erased and where questions go', () => {
    expect(mail.subject).toBe('Your Example account has been erased')
    expect(mail.text).toContain('erased')
    expect(mail.text).toContain('help@example.com')
    expect(mail.text).not.toMatch(/<[a-z]/i)
  })
})
