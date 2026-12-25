import { inspect } from 'node:util'

import { onTestFinished, vi } from 'vitest'

type Level = 'debug' | 'info' | 'warn' | 'error'
type ConsoleLevel = 'error' | 'warn' | 'log'

/** Any logger with the four level methods, such as `getLogger()` from `@hux/logger`. */
export type LevelLogger = Record<Level, (...args: never[]) => unknown>

/** What the capture reads from a spy, whatever it spies on. */
export interface Spied {
  mock: { calls: unknown[][] }
  mockRestore: () => void
}

export interface CapturedLogs {
  levels: Record<Level, Spied>
  console: Record<ConsoleLevel, Spied>
  /** How many log calls and console writes were made */
  count: () => number
  /** Every argument of every call, inspected with hidden fields shown */
  text: () => string
}

/**
 * Spies on every level of `log` and on console writes until the test ends; console writes are
 * swallowed. `text()` is every argument of every call, inspected with hidden fields shown, which is
 * stricter than any log serializer: a test that finds no secret in it finds none in the log.
 */
export function captureLogs(log: LevelLogger): CapturedLogs {
  const levels: Record<Level, Spied> = {
    debug: vi.spyOn(log, 'debug'),
    info: vi.spyOn(log, 'info'),
    warn: vi.spyOn(log, 'warn'),
    error: vi.spyOn(log, 'error'),
  }
  const writes: Record<ConsoleLevel, Spied> = {
    error: vi.spyOn(console, 'error').mockImplementation(() => undefined),
    warn: vi.spyOn(console, 'warn').mockImplementation(() => undefined),
    log: vi.spyOn(console, 'log').mockImplementation(() => undefined),
  }
  const spies: Spied[] = [...Object.values(levels), ...Object.values(writes)]
  onTestFinished(() => {
    for (const spy of spies) spy.mockRestore()
  })

  return {
    levels,
    console: writes,
    count: () => spies.reduce((total, spy) => total + spy.mock.calls.length, 0),
    text: () =>
      spies
        .flatMap((spy) => spy.mock.calls)
        .map((args) => inspect(args, { depth: Infinity, showHidden: true }))
        .join('\n'),
  }
}
