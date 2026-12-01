import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { EraseDeadlineError, msUntilNextRun, scheduleDailyErase } from '../src/index.js'

const MIN = 60_000
const HOUR = 60 * MIN

describe('msUntilNextRun', () => {
  const at = { hour: 4, minute: 15 }

  it('counts to later today, in UTC', () => {
    expect(msUntilNextRun(new Date('2026-06-01T03:00:00Z'), at)).toBe(75 * MIN)
  })

  it('counts to tomorrow once today’s time has passed', () => {
    expect(msUntilNextRun(new Date('2026-06-01T04:16:00Z'), at)).toBe(24 * HOUR - MIN)
  })

  it('is a full day when it is exactly the time', () => {
    expect(msUntilNextRun(new Date('2026-06-01T04:15:00Z'), at)).toBe(24 * HOUR)
  })

  it('crosses the end of a month and a year', () => {
    expect(msUntilNextRun(new Date('2026-12-31T23:00:00Z'), at)).toBe(5 * HOUR + 15 * MIN)
  })
})

describe('scheduleDailyErase', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-06-01T04:00:00Z'))
  })
  afterEach(() => {
    vi.useRealTimers()
  })
  const at = { hour: 4, minute: 15 }

  it('runs at the time, then again a day later', async () => {
    const run = vi.fn(async () => 'ok')
    const job = scheduleDailyErase({ at, deadlineMs: HOUR, run })

    await vi.advanceTimersByTimeAsync(14 * MIN)
    expect(run).toHaveBeenCalledTimes(0)
    await vi.advanceTimersByTimeAsync(MIN)
    expect(run).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(24 * HOUR)
    expect(run).toHaveBeenCalledTimes(2)
    job.stop()
  })

  it('stops', async () => {
    const run = vi.fn(async () => 'ok')
    scheduleDailyErase({ at, deadlineMs: HOUR, run }).stop()

    await vi.advanceTimersByTimeAsync(48 * HOUR)
    expect(run).not.toHaveBeenCalled()
  })

  it('reports a run that throws and still runs the next day', async () => {
    const failures: unknown[] = []
    const run = vi.fn(async () => {
      throw new Error('database down')
    })
    const job = scheduleDailyErase({ at, deadlineMs: HOUR, run, onFailure: (error) => failures.push(error) })

    await vi.advanceTimersByTimeAsync(15 * MIN)
    expect(failures).toEqual([new Error('database down')])
    await vi.advanceTimersByTimeAsync(24 * HOUR)
    expect(run).toHaveBeenCalledTimes(2)
    job.stop()
  })

  it('reports a run that throws before returning a promise', async () => {
    const failures: unknown[] = []
    const run = (() => {
      throw new Error('not even async')
    }) as () => Promise<void>
    const job = scheduleDailyErase({ at, deadlineMs: HOUR, run, onFailure: (error) => failures.push(error) })

    await vi.advanceTimersByTimeAsync(15 * MIN)
    expect(failures).toEqual([new Error('not even async')])
    job.stop()
  })

  it('reports a run still going at its deadline, and does not start another on top of it', async () => {
    const failures: unknown[] = []
    const lines: string[] = []
    let finish!: () => void
    const run = vi.fn(() => new Promise<void>((resolve) => (finish = resolve)))
    const job = scheduleDailyErase({
      at,
      deadlineMs: HOUR,
      run,
      onLine: (line) => lines.push(line),
      onFailure: (error) => failures.push(error),
    })

    await vi.advanceTimersByTimeAsync(15 * MIN + HOUR)
    expect(failures).toHaveLength(1)
    expect(failures[0]).toBeInstanceOf(EraseDeadlineError)

    await vi.advanceTimersByTimeAsync(23 * HOUR)
    expect(run).toHaveBeenCalledTimes(1)
    expect(lines).toContain('erase: the last run is still going, skipping this one')

    finish()
    await vi.advanceTimersByTimeAsync(24 * HOUR)
    expect(run).toHaveBeenCalledTimes(2)
    job.stop()
  })

  it('does not report a deadline for a run that finished in time', async () => {
    const failures: unknown[] = []
    const job = scheduleDailyErase({ at, deadlineMs: HOUR, run: async () => 'ok', onFailure: (e) => failures.push(e) })

    await vi.advanceTimersByTimeAsync(15 * MIN + 2 * HOUR)
    expect(failures).toEqual([])
    job.stop()
  })
})
