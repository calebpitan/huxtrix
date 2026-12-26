import type { ConfirmedImage, UploadSession, UploadState } from './session'

/**
 * How a body node, a gallery tile or the cover names its image, for as long as the editor session
 * lives: an `assetId` it came with from the server, or an `uploadId` made in this tab for a file
 * added here. A reference never changes: when an upload is ready, the node keeps its `uploadId`
 * and the session resolves it to the asset.
 */
export type ImageRef = { readonly assetId: string } | { readonly uploadId: string }

/** The draft's images as the server listed them when the page loaded */
export interface ImageListing {
  readonly images: readonly ConfirmedImage[]
  /** `false` when the server cut the list: an id not in it may still exist */
  readonly complete: boolean
}

/** What to draw for a reference */
export type ImageView =
  /** An upload of this session, in any state */
  | { readonly phase: 'upload'; readonly uploadId: string; readonly upload: UploadState }
  /** A stored image this page knows: from the listing, or confirmed in this session */
  | {
      readonly phase: 'stored'
      readonly assetId: string
      readonly src: string
      readonly width: number
      readonly height: number
    }
  /** The listing was complete and this image is not in it: deleted, or never this draft's */
  | { readonly phase: 'missing'; readonly assetId: string }
  /**
   * The listing was cut, or could not be read: the image may exist. Shown as "can't be shown right
   * now", with no Remove, and never left out of a save.
   */
  | { readonly phase: 'unknown'; readonly assetId: string }
  /** An `uploadId` this session never made: from another tab or an earlier page load */
  | { readonly phase: 'foreign'; readonly uploadId: string }

export interface SessionImages {
  /** Starts an upload; the caller puts `{ uploadId }` in the document */
  add(file: File): string
  resolve(ref: ImageRef): ImageView
  /**
   * What the session would save for `ref`, or `null` for nothing: an upload once it is ready, as
   * its asset; a stored or unknown image as it is; nothing for a missing or foreign one. A save asks
   * this only for uploads: a stored `{ assetId }` is written as it is, a missing one too, and the
   * server decides (`saved-images.ts`).
   */
  savedRef(ref: ImageRef): { readonly assetId: string } | null
  /** A pasted reference this session cannot draw: a foreign upload, or a missing image */
  dropsOnPaste(ref: ImageRef): boolean
  retry(uploadId: string): void
  cancel(uploadId: string): void
  imageLoaded(uploadId: string): void
  setListing(listing: ImageListing | null): void
  subscribe(listener: () => void): () => void
  /**
   * A number that changes whenever anything `resolve` answers may have changed: the snapshot for
   * `useSyncExternalStore`, since `resolve` builds a new object on every call.
   */
  version(): number
  dispose(): void
}

export interface SessionImagesOptions {
  /** Built with `onReady` set to the `onReady` this module passes in */
  createUploads: (onReady: (uploadId: string, image: ConfirmedImage) => void) => UploadSession
  listing: ImageListing | null
  /** An upload became ready: what a save writes for it changed, though no reference did */
  onReady: (uploadId: string) => void
}

/**
 * The one resolver of an editor session: every image the page draws, and every image a save
 * writes, goes through it. It never touches a document.
 */
export function createSessionImages(options: SessionImagesOptions): SessionImages {
  const listeners = new Set<() => void>()
  /** Images confirmed in this session, by asset id */
  const confirmed = new Map<string, ConfirmedImage>()
  let listing = options.listing
  let listed = indexOf(listing)

  let version = 0
  const notify = () => {
    version += 1
    for (const listener of [...listeners]) listener()
  }

  const uploads = options.createUploads((uploadId, image) => {
    confirmed.set(image.id, image)
    options.onReady(uploadId)
  })
  const stopUploads = uploads.subscribe(notify)

  const resolveAsset = (assetId: string): ImageView => {
    const known = confirmed.get(assetId) ?? listed.get(assetId)
    if (known) {
      return {
        phase: 'stored',
        assetId,
        src: known.url,
        width: known.width,
        height: known.height,
      }
    }
    if (listing?.complete) return { phase: 'missing', assetId }
    return { phase: 'unknown', assetId }
  }

  const resolve = (ref: ImageRef): ImageView => {
    if ('uploadId' in ref) {
      const upload = uploads.state(ref.uploadId)
      if (!upload) return { phase: 'foreign', uploadId: ref.uploadId }
      return { phase: 'upload', uploadId: ref.uploadId, upload }
    }
    return resolveAsset(ref.assetId)
  }

  return {
    add: (file) => uploads.add(file),
    resolve,
    savedRef(ref) {
      const view = resolve(ref)
      switch (view.phase) {
        case 'upload':
          return view.upload.phase === 'ready' ? { assetId: view.upload.assetId } : null
        case 'stored':
        case 'unknown':
          return { assetId: view.assetId }
        default:
          return null
      }
    },
    dropsOnPaste(ref) {
      const phase = resolve(ref).phase
      return phase === 'foreign' || phase === 'missing'
    },
    retry: (uploadId) => uploads.retry(uploadId),
    cancel: (uploadId) => uploads.cancel(uploadId),
    imageLoaded: (uploadId) => uploads.imageLoaded(uploadId),
    setListing(next) {
      listing = next
      listed = indexOf(next)
      notify()
    },
    subscribe(listener) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    version: () => version,
    dispose() {
      stopUploads()
      listeners.clear()
      uploads.dispose()
    },
  }
}

function indexOf(listing: ImageListing | null) {
  return new Map((listing?.images ?? []).map((image) => [image.id, image]))
}
