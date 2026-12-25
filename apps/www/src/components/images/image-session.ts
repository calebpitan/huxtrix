'use client'

import { createContext, use, useCallback, useSyncExternalStore } from 'react'

import type { ImageRef, ImageView, SessionImages } from '@/lib/uploads/images'

export interface ImageSession {
  /** The draft's images, or `null` where nothing resolves (no session, a static render) */
  images: SessionImages | null
  /** Whether a control may add an image: never while the draft's body could not be opened */
  canAdd: boolean
}

const NO_SESSION: ImageSession = { images: null, canAdd: false }

/** The draft session's images, for every surface that draws or adds one. `DraftScope` sets it. */
export const ImageSessionContext = createContext<ImageSession>(NO_SESSION)

export function useImageSession(): ImageSession {
  return use(ImageSessionContext)
}

/** Re-renders when anything the session's images resolve may have changed */
export function useImagesVersion(images: SessionImages | null): number {
  const subscribe = useCallback(
    (listener: () => void) => (images ? images.subscribe(listener) : () => undefined),
    [images],
  )
  const version = () => images?.version() ?? 0
  return useSyncExternalStore(subscribe, version, version)
}

/** What to draw for each reference, kept current */
export function useImageViews(refs: readonly ImageRef[]): ImageView[] {
  const { images } = useImageSession()
  useImagesVersion(images)
  if (!images) return refs.map(unresolved)
  return refs.map((ref) => images.resolve(ref))
}

/** The addresses of the references that can be drawn now, in order: for previews of the draft */
export function useDrawableSrcs(refs: readonly ImageRef[]): string[] {
  return useImageViews(refs).flatMap((view) => {
    const src = srcOf(view)
    return src === null ? [] : [src]
  })
}

/** Without a session a stored image cannot be drawn and an upload is not this page's */
function unresolved(ref: ImageRef): ImageView {
  return 'assetId' in ref
    ? { phase: 'unknown', assetId: ref.assetId }
    : { phase: 'foreign', uploadId: ref.uploadId }
}

/**
 * The address to draw for a view: the stored image, a ready upload's image, or the preview made
 * in this tab while it uploads. Never an address from anywhere else.
 */
export function srcOf(view: ImageView): string | null {
  if (view.phase === 'stored') return view.src
  if (view.phase !== 'upload') return null
  const upload = view.upload
  if (upload.phase === 'ready') return upload.src
  if (upload.phase === 'canceled') return null
  return upload.preview
}

/** Whether Remove is offered: an image that may still exist, but cannot be shown, is kept */
export function removable(view: ImageView): boolean {
  return view.phase !== 'unknown'
}

/** A key that follows the image when the list is reordered */
export function refKey(ref: ImageRef): string {
  return 'assetId' in ref ? `a:${ref.assetId}` : `u:${ref.uploadId}`
}
