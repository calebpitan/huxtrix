'use client'

import { useMemo } from 'react'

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
 * `url`): never drawn from that `url`, offered for Remove, and left out of a save.
 */
const NOT_UPLOADED: ImageView = { phase: 'foreign', uploadId: '' }

export function ImageElement(props: PlateElementProps<TElement>) {
  const readOnly = useReadOnly()
  const editor = useEditorRef()
  const valueVersion = useValueVersion()
  const { images, canAdd } = useImageSession()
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
  const nameOf = (index: number) => (single ? 'image' : `image ${index + 1}`)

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

  const handleRetry = (uploadId: string) => images?.retry(uploadId)

  const handleImageLoad = (index: number) => {
    const view = views[index]
    if (view?.phase === 'upload') images?.imageLoaded(view.uploadId)
  }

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
      <div contentEditable={false}>
        {single ? (
          <LandscapeImage
            src={views[0] ? srcOf(views[0]) : null}
            alt=""
            name="image"
            overlay={statusOf(0)}
            onLoad={() => handleImageLoad(0)}
            onRemove={removeOf(0) ? () => handleRemove(0) : undefined}
            onAdd={editing && canAdd ? handleAdd : undefined}
          />
        ) : (
          <ImageGrid
            urls={views.map(srcOf)}
            keys={keysOf(refs)}
            alt=""
            overlay={statusOf}
            onImageLoad={handleImageLoad}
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
