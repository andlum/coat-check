import { ERASE_AFTER_DAYS } from './window.js'

const day = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' })

/** The email to send someone who has just deleted their own account. Plain text; you send it. */
export function accountDeletedEmail(input: {
  appName: string
  supportEmail: string
  deletedAt: Date
  eraseAfter: Date
}): { subject: string; text: string } {
  const { appName, supportEmail } = input
  return {
    subject: `Your ${appName} account was deleted`,
    text: [
      `Your ${appName} account was deleted on ${day.format(input.deletedAt)}. You have been signed out everywhere.`,
      `Until ${day.format(input.eraseAfter)}, ${ERASE_AFTER_DAYS} days from now, we can restore it. To get it back, write to ${supportEmail} from this address.`,
      'After that date the account and everything in it are erased for good.',
      `If you did not delete your account, write to ${supportEmail} straight away.`,
    ].join('\n\n'),
  }
}

/** The email to send once the wait is over and the account has been erased. Plain text; you send it. */
export function accountErasedEmail(input: { appName: string; supportEmail: string }): { subject: string; text: string } {
  const { appName, supportEmail } = input
  return {
    subject: `Your ${appName} account has been erased`,
    text: [
      `Your ${appName} account and everything in it have now been erased. This cannot be undone.`,
      'This is the last email we will send you about it.',
      `Questions go to ${supportEmail}.`,
    ].join('\n\n'),
  }
}
