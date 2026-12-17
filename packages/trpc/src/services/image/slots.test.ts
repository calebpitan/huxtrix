import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

import { AssetBusyError } from '../../server/errors/asset/busy'
import { createImageSlots } from './slots'

beforeEach(() => {
  vi.useFakeTimers()
})

afterEach(() => {
  vi.useRealTimers()
})

const options = { slots: 1, maxWaiting: 2, maxWaitMs: 15_000 }

describe('image slots', () => {
  test('hand out the free slots at once', async () => {
    const slots = createImageSlots({ ...options, slots: 2 })
    await expect(slots.acquire()).resolves.toBeTypeOf('function')
    await expect(slots.acquire()).resolves.toBeTypeOf('function')
  })

  test('hand a released slot to the first waiter', async () => {
    const slots = createImageSlots(options)
    const release = await slots.acquire()
    const order: string[] = []
    const first = slots.acquire().then(() => order.push('first'))
    const second = slots.acquire().then(() => order.push('second'))

    release()
    await first
    expect(order).toEqual(['first'])
    void second
  })

  test('answer busy at once when the queue is full', async () => {
    const slots = createImageSlots(options)
    await slots.acquire()
    void slots.acquire().catch(() => undefined)
    void slots.acquire().catch(() => undefined)

    await expect(slots.acquire()).rejects.toBeInstanceOf(AssetBusyError)
  })

  test('answer busy after waiting too long, and leave the queue', async () => {
    const slots = createImageSlots(options)
    const release = await slots.acquire()
    const waiting = slots.acquire()
    const outcome = waiting.catch((error: unknown) => error)

    await vi.advanceTimersByTimeAsync(15_000)
    expect(await outcome).toBeInstanceOf(AssetBusyError)

    // The timed-out waiter is gone: the released slot goes to the next one to ask.
    release()
    await expect(slots.acquire()).resolves.toBeTypeOf('function')
  })

  test('count a release once, however often it is called', async () => {
    const slots = createImageSlots(options)
    const release = await slots.acquire()
    release()
    release()

    await slots.acquire()
    let granted = false
    void slots.acquire().then(() => {
      granted = true
    })
    await vi.advanceTimersByTimeAsync(0)
    expect(granted).toBe(false)
  })
})
