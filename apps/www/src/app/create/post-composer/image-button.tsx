'use client'

import { type ChangeEvent, useRef } from 'react'

import { ImageIcon } from 'lucide-react'

import { createPreview } from '@/components/images/previews'
import { Button } from '@/components/ui/button'
import { useTextEditor } from '@/compositions/editor'

const postMediaLimit = 10

export function PostImageButton() {
  const inputRef = useRef<HTMLInputElement>(null)
  const { draft, updateDraft } = useTextEditor()
  const full = draft.media.length >= postMediaLimit

  function choose(files: FileList | undefined) {
    const room = postMediaLimit - draft.media.length
    if (!files || room <= 0) return

    const urls: string[] = []
    for (const file of files) {
      if (urls.length >= room) break
      if (!file.type.startsWith('image/')) continue
      urls.push(createPreview(file).url)
    }
    if (urls.length === 0) return
    updateDraft({ media: [...draft.media, ...urls] })
  }

  const handleChange = (event: ChangeEvent<HTMLInputElement>) => {
    choose(event.target.files ?? undefined)
    event.target.value = ''
  }

  return (
    <>
      <input
        ref={inputRef}
        type="file"
        accept="image/*"
        multiple
        className="sr-only"
        disabled={full}
        onChange={handleChange}
      />
      <Button
        type="button"
        variant="ghost"
        size="icon"
        className="rounded-full"
        aria-label={full ? 'Image limit reached' : 'Add image'}
        disabled={full}
        onClick={() => inputRef.current?.click()}
      >
        <ImageIcon />
      </Button>
    </>
  )
}
