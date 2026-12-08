'use client'

import { Button } from '@/components/ui/button'
import { useTextEditor } from '@/compositions/editor'

export function SaveDraftButton() {
  const editor = useTextEditor()

  const handleSaveDraft = () => {
    editor.controller.save()
    editor.markSaved()
  }

  return (
    <Button
      type="button"
      variant="ghost"
      size="lg"
      className="h-11 rounded-full px-6 font-bold"
      onClick={handleSaveDraft}
    >
      Save draft
    </Button>
  )
}
