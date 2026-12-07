'use client'

import { X } from 'lucide-react'

import { Button } from '@/components/ui/button'
import { PostMediaGallery } from '@/compositions/card/PostMediaGallery'
import { useTextEditor } from '@/compositions/editor'

import { revokeBlob } from './blob'

export function PostImagePreview() {
  const { draft, updateDraft, state } = useTextEditor()
  const editing = state.mode !== 'preview'
  if (draft.media.length === 0) return null

  const handleRemove = (url: string) => {
    revokeBlob(url)
    updateDraft({ media: draft.media.filter((item) => item !== url) })
  }

  return (
    <PostMediaGallery
      urls={draft.media}
      alt=""
      action={
        editing
          ? (url) => (
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="bg-background/80 absolute right-2 top-2 rounded-full"
                aria-label="Remove image"
                onClick={() => handleRemove(url)}
              >
                <X />
              </Button>
            )
          : undefined
      }
    />
  )
}
