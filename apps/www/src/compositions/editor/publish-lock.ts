import type { DraftBody } from './draft-body'
import type { DraftSession } from './draft-store'

/**
 * The drafts this tab is publishing, and what each composer shows. Held by the create layout's
 * provider, so every surface of a draft (the page, the app bar, the column header, the publish
 * step) reads the one state.
 *
 * - A locked session takes no write of a saved field from any scope (`DraftScope` drops it), and
 *   its editors are read-only (`useDraftReadOnly`). Publish locks a session first, before it saves
 *   or sends anything, so nothing typed can fall between its save and its request. A publish that
 *   succeeds never unlocks: the session is dropped, and the page leaves for the post.
 * - A short post's composer registers how to read its value, so publish saves exactly what the
 *   composer shows (an article switched to Post holds the article's body until typed in).
 */
export class PublishLocks {
  private readonly locked = new Set<DraftSession>()
  private readonly composers = new Map<DraftSession, () => DraftBody>()
  private readonly listeners = new Set<() => void>()
  private version = 0

  readonly subscribe = (listener: () => void) => {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }

  /** Changes whenever a lock is taken or released, for `useSyncExternalStore`. */
  readonly getVersion = () => this.version

  /** Takes the lock; `false` when the session is already locked (a publish is in progress). */
  lock(session: DraftSession): boolean {
    if (this.locked.has(session)) return false
    this.locked.add(session)
    this.notify()
    return true
  }

  unlock(session: DraftSession) {
    if (this.locked.delete(session)) this.notify()
  }

  isLocked(session: DraftSession): boolean {
    return this.locked.has(session)
  }

  /** Registers the composer's reader for `session`; returns the unregister. */
  registerComposer(session: DraftSession, read: () => DraftBody): () => void {
    this.composers.set(session, read)
    return () => {
      if (this.composers.get(session) === read) this.composers.delete(session)
    }
  }

  /** What the composer of `session` shows now, or `undefined` when none is mounted. */
  composerValue(session: DraftSession): DraftBody | undefined {
    return this.composers.get(session)?.()
  }

  private notify() {
    this.version += 1
    for (const listener of [...this.listeners]) listener()
  }
}
