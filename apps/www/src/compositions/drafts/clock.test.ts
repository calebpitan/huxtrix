import { expect, test, vi } from 'vitest'

import { CLOCK_TICK_MS, type ClockEnv, createClock } from './clock'

function testEnv() {
  let now = 1_000
  let run: (() => void) | undefined
  let visible: (() => void) | undefined
  const env = {
    now: () => now,
    timeZone: () => 'UTC',
    setInterval: vi.fn((tick: () => void) => {
      run = tick
      return 'interval'
    }),
    clearInterval: vi.fn(),
    onVisible: vi.fn((tick: () => void) => {
      visible = tick
      return () => {
        visible = undefined
      }
    }),
  } satisfies ClockEnv
  return {
    env,
    advance: (ms: number) => {
      now += ms
      run?.()
    },
    becomeVisible: (ms: number) => {
      now += ms
      visible?.()
    },
  }
}

test('many readers share one interval, and the last to leave stops it', () => {
  const { env } = testEnv()
  const clock = createClock(env)

  const leave = [clock.subscribe(vi.fn()), clock.subscribe(vi.fn()), clock.subscribe(vi.fn())]
  expect(env.setInterval).toHaveBeenCalledExactlyOnceWith(expect.any(Function), CLOCK_TICK_MS)

  leave[0]?.()
  leave[1]?.()
  expect(env.clearInterval).not.toHaveBeenCalled()
  leave[2]?.()
  expect(env.clearInterval).toHaveBeenCalledExactlyOnceWith('interval')
})

test('the reading is one object between ticks, and a tick tells every reader', () => {
  const { env, advance } = testEnv()
  const clock = createClock(env)
  const told = vi.fn()
  clock.subscribe(told)

  const first = clock.getSnapshot()
  expect(clock.getSnapshot()).toBe(first)

  advance(CLOCK_TICK_MS)
  expect(told).toHaveBeenCalledOnce()
  expect(clock.getSnapshot()).toEqual({ now: 1_000 + CLOCK_TICK_MS, timeZone: 'UTC' })
})

test('a tab that becomes visible reads the time at once, not at the next tick', () => {
  const { env, becomeVisible } = testEnv()
  const clock = createClock(env)
  const told = vi.fn()
  clock.subscribe(told)
  // Read before the tab went to the background, as a row on screen would have.
  expect(clock.getSnapshot().now).toBe(1_000)

  // Hidden for ten minutes, longer than a tick, and the throttled interval has not run.
  becomeVisible(10 * 60_000)
  expect(told).toHaveBeenCalledOnce()
  expect(clock.getSnapshot().now).toBe(1_000 + 10 * 60_000)
})
