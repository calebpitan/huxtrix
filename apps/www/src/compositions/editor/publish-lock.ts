import type { DraftSession } from './draft-store'

/**
 * The drafts this tab is publishing. Held on the `TextEditorProvider` value, keyed by session,
 * so every surface of a draft (the page, the app bar, the column header, the publish
 * step) reads the one state.
 *
 * - A locked session takes no write of a saved field from any scope (`DraftScope` drops it), and
 *   its editors are read-only (`useDraftReadOnly`). Publish locks a session first, before it saves
 *   or sends anything, so nothing typed can fall between its save and its request. A publish that
 *   succeeds never unlocks: the session is dropped, and the page leaves for the post.
 */
export class PublishLocks {
  // Weak: a session the store dropped (a published draft stays locked) leaves with it.
  private readonly locked = new WeakSet<DraftSession>()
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
    if (!this.locked.has(session)) return
    this.locked.delete(session)
    this.notify()
  }

  isLocked(session: DraftSession): boolean {
    return this.locked.has(session)
  }

  private notify() {
    this.version += 1
    for (const listener of [...this.listeners]) listener()
  }
}
