import { inspect } from 'node:util'

import { getLogger } from '@hux/logger'

import { onTestFinished, vi } from 'vitest'

/** What the capture reads from a spy, whatever it spies on. */
interface Spied {
  mock: { calls: unknown[][] }
  mockRestore: () => void
}

export interface CapturedLogs {
  levels: Record<'debug' | 'info' | 'warn' | 'error', Spied>
  /** How many log calls and console writes were made */
  count: () => number
  /** Every argument of every call, inspected with hidden fields shown */
  text: () => string
}

/**
 * Spies on every level of the logger and on console writes until the test ends. `text()` is every
 * argument of every call, inspected with hidden fields shown, which is stricter than any log
 * serializer: a test that finds no secret in it finds none in the log.
 */
export function captureLogs(): CapturedLogs {
  const log = getLogger()
  const levels = {
    debug: vi.spyOn(log, 'debug'),
    info: vi.spyOn(log, 'info'),
    warn: vi.spyOn(log, 'warn'),
    error: vi.spyOn(log, 'error'),
  }
  const spies: Spied[] = [
    ...Object.values(levels),
    vi.spyOn(console, 'error').mockImplementation(() => undefined),
    vi.spyOn(console, 'warn').mockImplementation(() => undefined),
    vi.spyOn(console, 'log').mockImplementation(() => undefined),
  ]
  onTestFinished(() => {
    for (const spy of spies) spy.mockRestore()
  })

  return {
    levels,
    count: () => spies.reduce((total, spy) => total + spy.mock.calls.length, 0),
    text: () =>
      spies
        .flatMap((spy) => spy.mock.calls)
        .map((args) => inspect(args, { depth: Infinity, showHidden: true }))
        .join('\n'),
  }
}
