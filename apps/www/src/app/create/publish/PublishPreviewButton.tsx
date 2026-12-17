'use client'

import { useRouter } from 'next/navigation'

import { Button } from '@/components/ui/button'
import { useTextEditor } from '@/compositions/editor'

import { createPaths } from '../paths'

export function PublishPreviewButton() {
  const router = useRouter()
  const { state, toggleMode, scopeKey } = useTextEditor()

  const handlePreview = () => {
    if (state.mode !== 'preview') toggleMode()
    router.push(createPaths(scopeKey).edit)
  }

  return (
    <Button
      type="button"
      variant="outline"
      size="sm"
      className="rounded-full"
      onClick={handlePreview}
    >
      Preview
    </Button>
  )
}
