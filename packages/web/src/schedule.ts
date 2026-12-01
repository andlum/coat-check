const DAY_MS = 24 * 60 * 60 * 1000

/** Milliseconds from `now` to the next time the clock reads `at`, in UTC. Never zero: on the dot means tomorrow. */
export function msUntilNextRun(now: Date, at: { hour: number; minute: number }): number {
  const next = new Date(now)
  next.setUTCHours(at.hour, at.minute, 0, 0)
  if (next.getTime() <= now.getTime()) next.setTime(next.getTime() + DAY_MS)
  return next.getTime() - now.getTime()
}

/**
 * Calls `run` once a day at `at` (UTC) for as long as the process lives. Wrap the sweep in
 * `withEraseLock` inside `run` when more than one server is up.
 *
 * A run that throws, or is still going after `deadlineMs`, is reported to `onFailure` and the next
 * day's run is still scheduled. A run that overruns is not cancelled, and the next one waits for it:
 * two never overlap. The timer does not keep the process alive.
 */
export function scheduleDailyErase<T>(input: {
  at: { hour: number; minute: number }
  deadlineMs: number
  run: () => Promise<T>
  onLine?: (line: string) => void
  onFailure?: (error: unknown) => void
}): { stop: () => void } {
  const { at, deadlineMs, run, onLine, onFailure } = input
  let timer: ReturnType<typeof setTimeout> | undefined
  let running = false
  let stopped = false

  const schedule = () => {
    if (stopped) return
    const wait = msUntilNextRun(new Date(), at)
    onLine?.(`erase: next run in ${Math.round(wait / 60_000)} min`)
    timer = setTimeout(fire, wait)
    background(timer)
  }

  const fire = () => {
    schedule()
    if (running) {
      onLine?.('erase: the last run is still going, skipping this one')
      return
    }
    running = true
    onLine?.('erase: run started')
    const deadline = setTimeout(() => {
      onLine?.('erase: run passed its deadline')
      onFailure?.(new EraseDeadlineError(deadlineMs))
    }, deadlineMs)
    background(deadline)
    // `run` may throw before it returns a promise; treat that the same as a rejection.
    Promise.resolve()
      .then(run)
      .then(
        () => onLine?.('erase: run finished'),
        (error: unknown) => {
          onLine?.('erase: run failed')
          onFailure?.(error)
        },
      )
      .finally(() => {
        clearTimeout(deadline)
        running = false
      })
  }

  schedule()
  return {
    stop() {
      stopped = true
      clearTimeout(timer)
    },
  }
}

/** What `onFailure` gets when a run is still going after `deadlineMs`. */
export class EraseDeadlineError extends Error {
  override name = 'EraseDeadlineError'
  constructor(deadlineMs: number) {
    super(`The erase run was still going after ${deadlineMs} ms`)
  }
}

/** Under Node a pending timer keeps the process alive; this lets it exit. Elsewhere it does nothing. */
function background(timer: unknown): void {
  ;(timer as { unref?: () => void }).unref?.()
}
