import { describe, expect, test } from 'vitest'

import { createUploadQueue } from './queue'

describe('the upload queue', () => {
  test('grants slots first come, first served', async () => {
    const queue = createUploadQueue(1)
    const order: string[] = []
    const first = queue.request()
    const requests = ['second', 'third', 'fourth'].map((name) => {
      const request = queue.request()
      void request.granted.then((slot) => {
        order.push(name)
        slot.release()
      })
      return request
    })
    expect(queue.waiting).toBe(3)
    ;(await first.granted).release()
    await Promise.all(requests.map((request) => request.granted))
    await Promise.resolve()
    expect(order).toEqual(['second', 'third', 'fourth'])
    expect(queue.held).toBe(0)
  })

  test('a request that leaves the line gives its turn to the next', async () => {
    const queue = createUploadQueue(1)
    const first = queue.request()
    const second = queue.request()
    const third = queue.request()
    second.cancel()
    ;(await first.granted).release()
    await third.granted
    expect(queue.held).toBe(1)
    expect(queue.waiting).toBe(0)
  })
})
