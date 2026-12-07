'use client'

import { useMemo } from 'react'

import type { TImageElement } from 'platejs'
import type { PlateElementProps } from 'platejs/react'
import { PlateElement, useEditorRef, useReadOnly, useValueVersion } from 'platejs/react'

import { ImageGrid } from '@/components/images/ImageGrid'
import { LandscapeImage } from '@/components/images/LandscapeImage'

import { insertImagesAfter, moveImage, removeImage } from './image-edit'
import { imageRunAt } from './image-run'
import { pickImageFiles } from './insert-image'

export function ImageElement(props: PlateElementProps<TImageElement>) {
  const readOnly = useReadOnly()
  const editor = useEditorRef()
  const valueVersion = useValueVersion()
  const run = useMemo(
    () => imageRunAt(editor, props.element),
    [editor, props.element, valueVersion],
  )

  if (run.index > 0) {
    return (
      <PlateElement {...props} className="h-0 min-h-0 overflow-hidden p-0">
        {props.children}
      </PlateElement>
    )
  }

  const editing = !readOnly && run.paths.length > 0

  const handleAdd = () => {
    const after = run.paths[run.paths.length - 1]
    if (!after) return
    pickImageFiles((files) => insertImagesAfter(editor, after, files))
  }

  const handleRemove = (index: number) => {
    const path = run.paths[index]
    if (path) removeImage(editor, path)
  }

  const handleRemoveSingle = () => {
    handleRemove(0)
  }

  const handleMove = (from: number, to: number) => {
    const fromPath = run.paths[from]
    const toPath = run.paths[to]
    if (!fromPath || !toPath) return
    moveImage(editor, fromPath, toPath)
  }

  return (
    <PlateElement {...props} className="py-2.5">
      <div contentEditable={false}>
        {run.urls.length > 1 ? (
          <ImageGrid
            urls={run.urls}
            alt=""
            onRemove={editing ? handleRemove : undefined}
            onAdd={editing ? handleAdd : undefined}
            onMove={editing ? handleMove : undefined}
          />
        ) : (
          <LandscapeImage
            src={run.urls[0] ?? props.element.url}
            alt=""
            onRemove={editing ? handleRemoveSingle : undefined}
            onAdd={editing ? handleAdd : undefined}
          />
        )}
      </div>
      {props.children}
    </PlateElement>
  )
}
