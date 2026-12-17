import { AssetBusyError } from '../../server/errors/asset/busy'
import { IMAGE_MAX_WAITING, IMAGE_MAX_WAIT_MS, IMAGE_SLOTS } from './limits'

export interface ImageSlotsOptions {
  slots: number
  maxWaiting: number
  maxWaitMs: number
}

export interface ImageSlots {
  /**
   * Resolves to a release function once a slot is free. Fails with `AssetBusyError` at once when
   * `maxWaiting` confirms already wait, or after `maxWaitMs` without a slot. Release exactly once.
   */
  acquire(): Promise<() => void>
}

interface Waiter {
  grant: (release: () => void) => void
  timer: ReturnType<typeof setTimeout>
}

/** A counting semaphore with a bounded, timed queue, first come first served. */
export function createImageSlots(options: ImageSlotsOptions): ImageSlots {
  let free = options.slots
  const waiting: Waiter[] = []

  const release = () => {
    const next = waiting.shift()
    if (next) {
      clearTimeout(next.timer)
      next.grant(once())
    } else {
      free += 1
    }
  }

  const once = () => {
    let released = false
    return () => {
      if (released) return
      released = true
      release()
    }
  }

  return {
    acquire() {
      if (free > 0) {
        free -= 1
        return Promise.resolve(once())
      }
      if (waiting.length >= options.maxWaiting) return Promise.reject(new AssetBusyError())

      return new Promise((resolve, reject) => {
        const waiter: Waiter = {
          grant: resolve,
          timer: setTimeout(() => {
            // Always found: a granted waiter's timer is cleared first. Guarded anyway, since
            // `splice(-1, 1)` would drop the last waiter instead.
            const index = waiting.indexOf(waiter)
            if (index !== -1) waiting.splice(index, 1)
            reject(new AssetBusyError())
          }, options.maxWaitMs),
        }
        waiting.push(waiter)
      })
    },
  }
}

/** The slots every confirm in this process shares */
export const imageSlots = createImageSlots({
  slots: IMAGE_SLOTS,
  maxWaiting: IMAGE_MAX_WAITING,
  maxWaitMs: IMAGE_MAX_WAIT_MS,
})
