/** Days a deleted account waits before it may be erased. */
export const ERASE_AFTER_DAYS = 30

const DAY_MS = 24 * 60 * 60 * 1000

/** The moment an account deleted at `deletedAt` may first be erased. */
export function eraseAfter(deletedAt: Date): Date {
  return new Date(deletedAt.getTime() + ERASE_AFTER_DAYS * DAY_MS)
}

/** Accounts deleted before this moment have waited long enough by `now`. */
export function eraseCutoff(now: Date): Date {
  return new Date(now.getTime() - ERASE_AFTER_DAYS * DAY_MS)
}
