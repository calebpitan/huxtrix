/** Uploads in flight at once in one tab, across every draft and session */
export const UPLOAD_SLOTS = 3

export interface Slot {
  /** Gives the slot back. Safe to call more than once. */
  release(): void
}

export interface SlotRequest {
  /** Resolves with the slot once it is this request's turn */
  readonly granted: Promise<Slot>
  /** Leaves the line, or gives the slot back if it was granted */
  cancel(): void
}

export interface UploadQueue {
  request(): SlotRequest
  /** Slots held now. For tests. */
  readonly held: number
  /** Requests waiting for a slot. For tests. */
  readonly waiting: number
}

/** A first-come line for `slots` uploads at once */
export function createUploadQueue(slots = UPLOAD_SLOTS): UploadQueue {
  let held = 0
  const line: Array<() => void> = []

  const next = () => {
    while (held < slots && line.length > 0) line.shift()?.()
  }

  return {
    get held() {
      return held
    },
    get waiting() {
      return line.length
    },
    request() {
      let state: 'waiting' | 'held' | 'done' = 'waiting'
      const slot: Slot = {
        release() {
          if (state !== 'held') return
          state = 'done'
          held -= 1
          next()
        },
      }
      let grant!: () => void
      const granted = new Promise<Slot>((resolve) => {
        grant = () => {
          if (state !== 'waiting') return
          state = 'held'
          held += 1
          resolve(slot)
        }
      })
      line.push(grant)
      next()
      return {
        granted,
        cancel() {
          if (state === 'waiting') {
            state = 'done'
            const index = line.indexOf(grant)
            if (index >= 0) line.splice(index, 1)
            return
          }
          slot.release()
        },
      }
    },
  }
}

let tabQueue: UploadQueue | null = null

/** The one queue of this tab */
export function tabUploadQueue(): UploadQueue {
  tabQueue ??= createUploadQueue()
  return tabQueue
}
