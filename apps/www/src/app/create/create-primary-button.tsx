'use client'

import { ArrowRight } from 'lucide-react'
import { useRouter } from 'next/navigation'

import { Button } from '@/components/ui/button'
import { useTextEditor } from '@/compositions/editor'

import { PublishButtonLabel } from './publish/PublishButtonLabel'
import { usePublishRequest } from './publish/request'
import { useDraftPaths } from './use-draft-paths'

export function CreatePrimaryButton() {
  const router = useRouter()
  const editor = useTextEditor()
  const paths = useDraftPaths()
  const { publishing, requestPublish } = usePublishRequest()
  const isArticle = editor.draft.type === 'article'

  if (isArticle) {
    return (
      <Button
        type="button"
        size="lg"
        className="h-11 rounded-full px-7 font-bold has-[>svg]:px-7"
        onClick={() => router.push(paths.publish)}
      >
        Next
        <ArrowRight strokeWidth={2.5} aria-hidden />
      </Button>
    )
  }

  return (
    <Button
      type="button"
      size="lg"
      className="h-11 rounded-full px-7 font-bold"
      disabled={publishing}
      aria-busy={publishing || undefined}
      onClick={requestPublish}
    >
      <PublishButtonLabel publishing={publishing} label="Post" />
    </Button>
  )
}
