/** The time a relative "Edited …" is worded against, and the zone for its calendar days. */
export interface ClockReading {
  now: number
  timeZone: string
}

/** How often the shared clock moves while something reads it: a row is never off by more. */
export const CLOCK_TICK_MS = 15_000

/** The parts of the browser the clock uses; a test passes its own. */
export interface ClockEnv {
  now: () => number
  timeZone: () => string
  setInterval: (run: () => void, ms: number) => unknown
  clearInterval: (handle: unknown) => void
  /** Calls `run` when the page becomes visible again; returns the call that stops it. */
  onVisible: (run: () => void) => () => void
}

function browserEnv(): ClockEnv {
  return {
    now: () => Date.now(),
    timeZone: () => Intl.DateTimeFormat().resolvedOptions().timeZone,
    setInterval: (run, ms) => window.setInterval(run, ms),
    clearInterval: (handle) => window.clearInterval(handle as number),
    onVisible: (run) => {
      const handleVisibility = () => {
        if (document.visibilityState === 'visible') run()
      }
      document.addEventListener('visibilitychange', handleVisibility)
      return () => document.removeEventListener('visibilitychange', handleVisibility)
    },
  }
}

const serverEnv: ClockEnv = {
  now: () => Date.now(),
  timeZone: () => 'UTC',
  setInterval: () => undefined,
  clearInterval: () => undefined,
  onVisible: () => () => undefined,
}

/**
 * One clock for every row on the page: a single interval while anything subscribes, none after.
 * A tab that comes back from the background reads the time at once, so a row is not left behind
 * by a throttled timer. The reading is one object between ticks, as `useSyncExternalStore` wants.
 */
export function createClock(env: ClockEnv = browserEnv()) {
  const listeners = new Set<() => void>()
  let reading: ClockReading | null = null
  let interval: unknown
  let stopVisible: (() => void) | undefined

  const tick = () => {
    reading = { now: env.now(), timeZone: env.timeZone() }
    for (const listener of listeners) listener()
  }

  return {
    subscribe: (listener: () => void) => {
      listeners.add(listener)
      if (listeners.size === 1) {
        interval = env.setInterval(tick, CLOCK_TICK_MS)
        stopVisible = env.onVisible(tick)
      }
      return () => {
        listeners.delete(listener)
        if (listeners.size === 0) {
          env.clearInterval(interval)
          stopVisible?.()
          stopVisible = undefined
          // The next reader starts from the time it subscribes, not from when the last one left.
          reading = null
        }
      }
    },
    getSnapshot: (): ClockReading => {
      reading ??= { now: env.now(), timeZone: env.timeZone() }
      return reading
    },
  }
}

let browserClock: ReturnType<typeof createClock> | undefined

/**
 * The tab's clock, made on first use in the browser. On the server each call gets its own, never
 * kept in the module, so no request reads a time another one left there.
 */
export function getBrowserClock() {
  if (typeof window === 'undefined') return createClock(serverEnv)
  browserClock ??= createClock()
  return browserClock
}
