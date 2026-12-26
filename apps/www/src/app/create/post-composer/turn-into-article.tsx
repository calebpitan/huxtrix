'use client'

import { ArrowRight, FileText } from 'lucide-react'

import { Button } from '@/components/ui/button'
import { useTextEditor } from '@/compositions/editor/TextEditorProvider'

import { articleBodyFromPost } from './body'

export function TurnIntoArticle() {
  const { draft, updateDraft } = useTextEditor()

  const handleConvert = () => {
    updateDraft({
      type: 'article',
      body: articleBodyFromPost(draft.body, draft.media),
      media: [],
    })
  }

  return (
    <Button
      type="button"
      variant="outline"
      className="h-auto w-full justify-between whitespace-normal rounded-2xl bg-transparent px-4 py-3 text-left font-normal shadow-none dark:bg-transparent"
      onClick={handleConvert}
    >
      <span className="flex min-w-0 items-center gap-3">
        <span className="bg-foreground/10 flex size-10 shrink-0 items-center justify-center rounded-full">
          <FileText aria-hidden />
        </span>
        <span className="min-w-0 whitespace-normal">
          <span className="block text-sm font-semibold">Going long? Turn this into an article</span>
          <span className="text-muted-foreground block text-xs font-normal leading-snug">
            Your text carries over. Add a title, headings, images and code blocks.
          </span>
        </span>
      </span>
      <ArrowRight aria-hidden />
    </Button>
  )
}
