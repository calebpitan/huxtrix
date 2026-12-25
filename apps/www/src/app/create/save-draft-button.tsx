'use client'

import { Button } from '@/components/ui/button'
import { useDraftStore } from '@/compositions/editor/TextEditorProvider'

export function SaveDraftButton() {
  const store = useDraftStore()

  // Every draft the layout holds, not only this one: the same flush as the leave dialog's.
  const handleSaveDraft = () => {
    void store.flushAll()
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
