import type { ImageListing, ImageView, SessionImages } from '@/lib/uploads/images'

/** A draft's images that never go stale: `end` disposes the current ones, and the next use builds new */
export interface LiveImages extends SessionImages {
  /** Stops every upload and releases every preview of the current images, and tells listeners */
  end(): void
  /**
   * Resolves once none of the uploads `shown()` names is in flight (checking, waiting for the
   * draft, queued, uploading, processing), with how many of them cannot be saved: failed,
   * canceled, unknown to this page, or waiting for a first save that stopped (that one does not
   * go on by itself). `shown` is read again on every change, so an image removed
   * meanwhile no longer counts. Rejects with an `AbortError` when `signal` aborts.
   */
  settle(shown: () => readonly ShownUpload[], signal?: AbortSignal): Promise<SettledImages>
  /**
   * What the uploads `shown` names would lose if the page went away now, read without building
   * images: `uploading` for each on its way (it would be canceled), `failed` for each failed,
   * canceled or waiting on a first save that stopped (never in the draft). A ready upload, one
   * unknown to this page, and every upload while no images are built count for neither.
   */
  leaveRisk(shown: readonly ShownUpload[]): ImageLeaveRisk
  /**
   * What the uploads `shown` names are doing now, read without building images: whether one is on
   * its way, and the fields that show one not ready (on its way, failed, canceled, unknown to this
   * page). `null` while no images are built: nothing is known.
   */
  uploadState(shown: readonly ShownUpload[]): UploadState | null
}

/** What a draft's shown uploads are doing: what publish's texts about images follow */
export interface UploadState {
  onTheWay: boolean
  /** Each once */
  unready: ImageField[]
}

/** Uploads a leave would lose, counted once each */
export interface ImageLeaveRisk {
  uploading: number
  failed: number
}

/** Where a draft shows an image: its cover, a post's gallery, or the body */
export type ImageField = 'cover' | 'media' | 'body'

/** An upload the draft shows, and where */
export interface ShownUpload {
  uploadId: string
  field: ImageField
}

/**
 * What the uploads came to once none is in flight: how many shown places hold an upload that will
 * not be saved, and which fields those are in (each once; `DraftStore.settleImages` puts them in the
 * order cover, media, body).
 */
export interface SettledImages {
  failed: number
  fields: ImageField[]
}

/**
 * Whether an upload waits for a first save that stopped: it does not go on by itself, only once
 * the author acts (Retry, or a change that lifts the stop).
 */
function waitsOnStop(view: ImageView): boolean {
  return (
    view.phase === 'upload' &&
    view.upload.phase === 'waiting-for-draft' &&
    view.upload.wait.kind === 'stopped'
  )
}

/** Whether an upload is on its way to ready or failed by itself */
function inFlight(view: ImageView): boolean {
  if (view.phase !== 'upload' || waitsOnStop(view)) return false
  const phase = view.upload.phase
  return phase !== 'ready' && phase !== 'failed' && phase !== 'canceled'
}

/** Whether an upload the draft shows will not be saved without the author */
function unsaveable(view: ImageView): boolean {
  if (view.phase === 'foreign' || waitsOnStop(view)) return true
  return (
    view.phase === 'upload' && (view.upload.phase === 'failed' || view.upload.phase === 'canceled')
  )
}

function abortError(): DOMException {
  return new DOMException('The wait for the uploads was aborted', 'AbortError')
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

  const subscribeLive = (listener: () => void) => {
    listeners.add(listener)
    return () => {
      listeners.delete(listener)
    }
  }

  const settle: LiveImages['settle'] = (shown, signal) => {
    if (signal?.aborted) return Promise.reject(abortError())
    return new Promise((resolve, reject) => {
      let unsubscribe: () => void = () => undefined
      const finish = (outcome: SettledImages | DOMException) => {
        unsubscribe()
        signal?.removeEventListener('abort', handleAbort)
        if (outcome instanceof DOMException) reject(outcome)
        else resolve(outcome)
      }
      const handleAbort = () => finish(abortError())
      // The images the wait is for, never built by it: once they end (the layout unmounts, the
      // draft is dropped) the wait is over, and no shown upload will be saved.
      const held = current
      const check = () => {
        const ended = held === null || current !== held
        const views = shown().map(({ uploadId, field }) => ({
          field,
          view: ended ? null : held.resolve({ uploadId }),
        }))
        if (views.some(({ view }) => view !== null && inFlight(view))) return false
        const failed = views.filter(({ view }) => view === null || unsaveable(view))
        const fields = new Set(failed.map(({ field }) => field))
        finish({
          failed: failed.length,
          fields: [...fields],
        })
        return true
      }
      if (check()) return
      signal?.addEventListener('abort', handleAbort, { once: true })
      // Every change of an upload notifies here, and so does `end` (a draft dropped meanwhile).
      unsubscribe = subscribeLive(() => {
        check()
      })
    })
  }

  const leaveRisk: LiveImages['leaveRisk'] = (shown) => {
    const risk: ImageLeaveRisk = { uploading: 0, failed: 0 }
    const images = current
    if (!images) return risk
    for (const uploadId of new Set(shown.map((upload) => upload.uploadId))) {
      const view = images.resolve({ uploadId })
      if (view.phase !== 'upload') continue
      if (inFlight(view)) risk.uploading += 1
      else if (unsaveable(view)) risk.failed += 1
    }
    return risk
  }

  const uploadState: LiveImages['uploadState'] = (shown) => {
    const images = current
    if (!images) return null
    let onTheWay = false
    const unready = new Set<ImageField>()
    for (const { uploadId, field } of shown) {
      const view = images.resolve({ uploadId })
      if (view !== null && inFlight(view)) onTheWay = true
      if (view === null || inFlight(view) || unsaveable(view)) unready.add(field)
    }
    return { onTheWay, unready: [...unready] }
  }

  return {
    settle,
    leaveRisk,
    uploadState,
    add: (file) => live().add(file),
    resolve: (ref) => live().resolve(ref),
    savedRef: (ref) => live().savedRef(ref),
    dropsOnPaste: (ref) => live().dropsOnPaste(ref),
    retry: (uploadId) => live().retry(uploadId),
    cancel: (uploadId) => current?.cancel(uploadId),
    imageLoaded: (uploadId) => current?.imageLoaded(uploadId),
    // New images read the session's listing when they are built.
    setListing: (listing: ImageListing | null) => current?.setListing(listing),
    subscribe: subscribeLive,
    version: () => version,
    dispose: end,
    end,
  }
}
