'use client'

import { useMemo, useRef } from 'react'

import type { TElement } from 'platejs'
import type { PlateElementProps } from 'platejs/react'
import { PlateElement, useEditorRef, useReadOnly, useValueVersion } from 'platejs/react'

import { ImageGrid } from '@/components/images/ImageGrid'
import { ImageStatus } from '@/components/images/ImageStatus'
import { LandscapeImage } from '@/components/images/LandscapeImage'
import {
  refKey,
  removable,
  srcOf,
  useImageSession,
  useImageViews,
} from '@/components/images/image-session'
import type { ImageRef, ImageView } from '@/lib/uploads/images'

import { insertImagesAfter, moveImage, removeImage } from './image-edit'
import { refOfImageNode } from './image-ref'
import { imageRunAt } from './image-run'
import { pickImageFiles } from './insert-image'

/**
 * What a node that holds no reference shows (a stored node from before uploads, with only a
 * `url`): never drawn from that `url`, and offered for Remove. A save leaves it out
 * (`saved-images.ts`).
 */
const NOT_UPLOADED: ImageView = { phase: 'foreign', uploadId: '' }

export function ImageElement(props: PlateElementProps<TElement>) {
  const readOnly = useReadOnly()
  const editor = useEditorRef()
  const valueVersion = useValueVersion()
  const { images, canAdd } = useImageSession()
  const frameRef = useRef<HTMLDivElement>(null)
  const run = useMemo(
    () => imageRunAt(editor, props.element),
    // The run changes with the document, not with the element object alone.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [editor, props.element, valueVersion],
  )
  const refs = run.nodes.map((node) => refOfImageNode(node))
  const held = refs.filter((ref): ref is ImageRef => ref !== null)
  const resolved = useImageViews(held)
  let next = 0
  const views = refs.map((ref) => (ref ? (resolved[next++] ?? NOT_UPLOADED) : NOT_UPLOADED))

  if (run.index > 0) {
    return (
      <PlateElement {...props} className="h-0 min-h-0 overflow-hidden p-0">
        {props.children}
      </PlateElement>
    )
  }

  const editing = !readOnly && run.paths.length > 0
  const single = views.length === 1
  // By the image's place among the body's images, as the announcer says it: "Retry image 2".
  const nameOf = (index: number) => `image ${run.place + index}`

  const handleAdd = () => {
    const after = run.paths[run.paths.length - 1]
    if (!after) return
    pickImageFiles((files) => insertImagesAfter(editor, after, files))
  }

  const handleRemove = (index: number) => {
    const path = run.paths[index]
    if (!path) return
    removeImage(editor, path)
    editor.tf.focus()
  }

  const handleMove = (from: number, to: number) => {
    const fromPath = run.paths[from]
    const toPath = run.paths[to]
    if (!fromPath || !toPath) return
    moveImage(editor, fromPath, toPath)
  }

  // Retry goes as the state leaves failed: focus stays with that image, on its Remove.
  const handleRetry = (uploadId: string) => {
    const index = views.findIndex((view) => view.phase === 'upload' && view.uploadId === uploadId)
    frameRef.current
      ?.querySelector<HTMLButtonElement>(`[aria-label="Remove ${nameOf(index)}"]`)
      ?.focus()
    images?.retry(uploadId)
  }

  const handleReleasePreview = (index: number) => {
    const view = views[index]
    if (view?.phase === 'upload') images?.imageLoaded(view.uploadId)
  }

  const handleReleaseSinglePreview = () => handleReleasePreview(0)

  const handleRemoveSingle = () => handleRemove(0)

  const statusOf = (index: number) => {
    const view = views[index]
    if (!view) return null
    return (
      <ImageStatus
        view={view}
        name={nameOf(index)}
        onRetry={editing ? handleRetry : undefined}
        compact={!single}
      />
    )
  }

  const removeOf = (index: number) => {
    const view = views[index]
    return editing && view !== undefined && removable(view)
  }

  return (
    <PlateElement {...props} className="py-2.5">
      <div ref={frameRef} contentEditable={false}>
        {single ? (
          <LandscapeImage
            src={views[0] ? srcOf(views[0]) : null}
            alt=""
            name={nameOf(0)}
            overlay={statusOf(0)}
            onSettled={handleReleaseSinglePreview}
            onRemove={removeOf(0) ? handleRemoveSingle : undefined}
            onAdd={editing && canAdd ? handleAdd : undefined}
          />
        ) : (
          <ImageGrid
            urls={views.map(srcOf)}
            keys={keysOf(refs)}
            alt=""
            firstPlace={run.place}
            overlay={statusOf}
            onImageSettled={handleReleasePreview}
            onRemove={editing ? handleRemove : undefined}
            removable={removeOf}
            onAdd={editing && canAdd ? handleAdd : undefined}
            onMove={editing ? handleMove : undefined}
          />
        )}
      </div>
      {props.children}
    </PlateElement>
  )
}

/** A key per node that follows it when the run is reordered; a repeat gets its occurrence */
function keysOf(refs: (ImageRef | null)[]): string[] {
  const seen = new Map<string, number>()
  return refs.map((ref) => {
    const key = ref ? refKey(ref) : 'legacy'
    const occurrence = seen.get(key) ?? 0
    seen.set(key, occurrence + 1)
    return occurrence === 0 ? key : `${key}#${occurrence}`
  })
}
