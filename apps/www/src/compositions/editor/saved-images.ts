/**
 * What a save writes for the draft's images: the session's projection of the cover, the gallery
 * and the body's image nodes onto asset ids. No React, no Plate import: it reads plain data.
 *
 * An upload is written once it is ready, as its asset. Until then, and when it failed, was
 * canceled or is from another page, the save leaves it out: the cover keeps the one it replaces
 * (or none), the gallery goes without it, and the body drops its node. So a save never names an
 * asset that is pending or failed, and the server never sees an `uploadId`.
 */
import type { ImageRef, SessionImages } from '@/lib/uploads/images'

import type { DraftCover } from './draft-store'

/** What the projection asks of the images: what a save writes for a reference */
export type ImageSaver = Pick<SessionImages, 'savedRef'>

/**
 * The images as the last save of a publish will see them once the uploads settle: a ready upload
 * is its asset, and one still on its way (checking, waiting for the draft, queued, uploading,
 * processing) stands for the asset it will be, by its upload id. A failed or canceled upload, one
 * from another page, and one waiting on a first save that stopped stay out. The publish check reads
 * the draft through it (`local-check.ts`); no save does.
 */
export function afterUploadsSettle(
  images: Pick<SessionImages, 'resolve' | 'savedRef'> | null,
): ImageSaver | null {
  if (!images) return null
  return {
    savedRef: (ref) => {
      const saved = images.savedRef(ref)
      if (saved || !('uploadId' in ref)) return saved
      const view = images.resolve(ref)
      if (view.phase !== 'upload') return null
      const { upload } = view
      if (upload.phase === 'failed' || upload.phase === 'canceled') return null
      if (upload.phase === 'waiting-for-draft' && upload.wait.kind === 'stopped') return null
      return { assetId: ref.uploadId }
    },
  }
}

/** The asset a save writes for `ref`, or `null` to leave it out */
function savedAssetOf(ref: ImageRef, images: ImageSaver | null): string | null {
  // A stored asset is the server's own: written as it is, whatever the listing says of it, even
  // `missing`. A listing can be older than the draft; the server refuses an id it no longer holds.
  // Pinned by saved-images.test.ts: do not ask `savedRef` here.
  if ('assetId' in ref) return ref.assetId
  return images?.savedRef(ref)?.assetId ?? null
}

/** The cover a save writes: the upload's asset once ready, else the cover it replaces, or none */
export function savedCoverOf(cover: DraftCover | null, images: ImageSaver | null): string | null {
  if (!cover) return null
  if ('assetId' in cover) return cover.assetId
  return savedAssetOf({ uploadId: cover.uploadId }, images) ?? cover.replaces
}

/** The gallery a save writes: stored assets and ready uploads, in order */
export function savedMediaOf(media: readonly ImageRef[], images: ImageSaver | null): string[] {
  return media.flatMap((ref) => {
    const assetId = savedAssetOf(ref, images)
    return assetId === null ? [] : [assetId]
  })
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

const IMAGE_TYPE = 'img'

/**
 * The image node a save writes for `node`, or `null` to leave it out. It holds exactly `type`,
 * `id`, `assetId` and `children`: the body table refuses any other key on an image.
 */
function savedImageNode(node: Record<string, unknown>, images: ImageSaver | null) {
  let assetId: string | null = null
  if (typeof node.assetId === 'string' && node.assetId) {
    // A stored asset is the server's own: written as it is, as the cover's and the gallery's are.
    assetId = node.assetId
  } else if (typeof node.uploadId === 'string' && node.uploadId) {
    assetId = savedAssetOf({ uploadId: node.uploadId }, images)
  }
  // A node with only a `url` (from before uploads) is never saved.
  if (assetId === null) return null
  return {
    type: IMAGE_TYPE,
    ...(node.id === undefined ? {} : { id: node.id }),
    assetId,
    children: [{ text: '' }],
  }
}

/**
 * The body's nodes as a save writes them: every image node through {@link savedImageNode}, and an
 * element left with no children by that is left out too, and so on upward. Nodes with no image
 * below them are the editor's own (by reference); the editor's value is never changed. `null` when
 * the list itself was emptied that way.
 */
function projectNodes(nodes: readonly unknown[], images: ImageSaver | null): unknown[] | null {
  const kept: unknown[] = []
  let changed = false

  for (const node of nodes) {
    if (!isRecord(node)) {
      kept.push(node)
      continue
    }
    if (node.type === IMAGE_TYPE) {
      const saved = savedImageNode(node, images)
      changed = true
      if (saved) kept.push(saved)
      continue
    }
    if (Array.isArray(node.children) && node.children.length > 0) {
      const children = projectNodes(node.children, images)
      if (children === node.children) {
        kept.push(node)
        continue
      }
      changed = true
      if (children !== null) kept.push({ ...node, children })
      continue
    }
    kept.push(node)
  }

  if (nodes.length > 0 && kept.length === 0) return null
  return changed ? kept : (nodes as unknown[])
}

/**
 * The body a save writes, from the editor's nodes (see `draftBodyNodes`): `undefined` passes
 * through (a body that is not JSON, which the save leaves as the server holds it).
 */
export function savedBodyNodes(
  nodes: readonly unknown[] | undefined,
  images: ImageSaver | null,
): unknown[] | undefined {
  if (nodes === undefined) return undefined
  return projectNodes(nodes, images) ?? []
}

/** Every `uploadId` the nodes' image nodes hold, at any depth */
export function bodyUploadIds(nodes: readonly unknown[] | undefined): Set<string> {
  const ids = new Set<string>()
  const walk = (list: readonly unknown[]) => {
    for (const node of list) {
      if (!isRecord(node)) continue
      if (node.type === IMAGE_TYPE && typeof node.uploadId === 'string') ids.add(node.uploadId)
      if (Array.isArray(node.children)) walk(node.children)
    }
  }
  if (nodes) walk(nodes)
  return ids
}
