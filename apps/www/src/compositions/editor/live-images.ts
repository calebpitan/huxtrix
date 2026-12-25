import type { ImageListing, SessionImages } from '@/lib/uploads/images'

/** A draft's images that never go stale: `end` disposes the current ones, and the next use builds new */
export interface LiveImages extends SessionImages {
  /** Stops every upload and releases every preview of the current images, and tells listeners */
  end(): void
}

/**
 * One object for the life of a draft session, handed to every surface. Each call goes to the
 * current images, built by `build` on first use and again after {@link LiveImages.end}. So a surface
 * that kept this object never reaches disposed images: React's strict mode runs the layout's
 * cleanup between its two mounts, and a scope that memoised what it read would otherwise keep the
 * disposed ones until something else rendered it.
 */
export function liveImages(build: () => SessionImages): LiveImages {
  let current: SessionImages | null = null
  let stopListening: (() => void) | null = null
  let version = 0
  const listeners = new Set<() => void>()

  const notify = () => {
    version += 1
    for (const listener of [...listeners]) listener()
  }

  const live = () => {
    if (!current) {
      current = build()
      stopListening = current.subscribe(notify)
    }
    return current
  }

  const end = () => {
    if (!current) return
    const ended = current
    current = null
    stopListening?.()
    stopListening = null
    ended.dispose()
    // What a surface resolved came from the images just ended: it reads again from new ones.
    notify()
  }

  return {
    add: (file) => live().add(file),
    resolve: (ref) => live().resolve(ref),
    savedRef: (ref) => live().savedRef(ref),
    dropsOnPaste: (ref) => live().dropsOnPaste(ref),
    retry: (uploadId) => live().retry(uploadId),
    cancel: (uploadId) => current?.cancel(uploadId),
    imageLoaded: (uploadId) => current?.imageLoaded(uploadId),
    // New images read the session's listing when they are built.
    setListing: (listing: ImageListing | null) => current?.setListing(listing),
    subscribe: (listener) => {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    version: () => version,
    dispose: end,
    end,
  }
}
