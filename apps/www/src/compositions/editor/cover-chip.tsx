'use client'

import { type ChangeEvent, useRef } from 'react'

import { ImageIcon, X } from 'lucide-react'

import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'

import { useTextEditor } from './TextEditorProvider'

function revokeBlob(url: string | null) {
  if (url?.startsWith('blob:')) URL.revokeObjectURL(url)
}

export function CoverChip() {
  const inputRef = useRef<HTMLInputElement>(null)
  const { draft, updateDraft } = useTextEditor()
  const coverUrl = draft.coverUrl

  function choose(file: File | undefined) {
    if (!file?.type.startsWith('image/')) return
    revokeBlob(coverUrl)
    updateDraft({ coverUrl: URL.createObjectURL(file) })
  }

  const handleChange = (event: ChangeEvent<HTMLInputElement>) => {
    choose(event.target.files?.[0])
    event.target.value = ''
  }

  const handleCoverClick = () => {
    inputRef.current?.click()
  }

  const handleRemoveClick = () => {
    revokeBlob(coverUrl)
    updateDraft({ coverUrl: null })
  }

  return (
    <div className="flex items-center gap-1">
      <input
        ref={inputRef}
        type="file"
        accept="image/*"
        className="sr-only"
        onChange={handleChange}
      />
      <Button
        variant="outline"
        size="lg"
        className={cn(
          'rounded-full bg-transparent shadow-none dark:bg-transparent',
          !coverUrl && 'border-dashed',
        )}
        aria-label={coverUrl ? 'Replace cover' : undefined}
        onClick={handleCoverClick}
      >
        {coverUrl ? (
          <img src={coverUrl} alt="" className="h-6 w-10 rounded-full object-cover" />
        ) : (
          <>
            <ImageIcon />
            Add cover
          </>
        )}
      </Button>
      {coverUrl ? (
        <Button variant="ghost" size="icon" aria-label="Remove cover" onClick={handleRemoveClick}>
          <X />
        </Button>
      ) : null}
    </div>
  )
}
