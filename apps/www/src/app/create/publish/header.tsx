'use client'

import { ArrowLeft } from 'lucide-react'
import { useRouter } from 'next/navigation'

import { Button } from '@/components/ui/button'
import { useOnDevice, useSaveStatus } from '@/compositions/editor/TextEditorProvider'
import {
  ON_DEVICE_WORD,
  PUBLISH_STATUS_TEXT,
  showsOnDevice,
} from '@/compositions/editor/draft-save-copy'

import { SaveDraftButton } from '../save-draft-button'
import { useDraftPaths } from '../use-draft-paths'
import { PublishButtonLabel } from './PublishButtonLabel'
import { usePublishRequest } from './request'

export function PublishHeader() {
  const router = useRouter()
  const paths = useDraftPaths()
  const status = useSaveStatus()
  const { publishing, requestPublish } = usePublishRequest()
  const onDevice = useOnDevice()
  const statusText = !status
    ? null
    : showsOnDevice(status, onDevice)
      ? ON_DEVICE_WORD
      : PUBLISH_STATUS_TEXT[status.phase]

  return (
    <header className="bg-background sticky top-0 z-40 hidden w-full shrink-0 px-2 lg:block lg:px-0">
      <div className="flex w-full items-center gap-3 py-2">
        <Button
          type="button"
          variant="ghost"
          className="rounded-full font-bold"
          onClick={() => router.push(paths.edit)}
        >
          <ArrowLeft aria-hidden />
          Back to editing
        </Button>

        <div className="ms-auto flex min-w-0 items-center justify-end gap-3">
          {statusText ? (
            <p className="text-muted-foreground flex min-w-0 items-center gap-2 text-sm">
              {status?.phase === 'saved' && (
                <span className="size-2 shrink-0 rounded-full bg-emerald-500" aria-hidden />
              )}
              <span className="truncate">{statusText}</span>
            </p>
          ) : null}
          <SaveDraftButton />
          <Button
            type="button"
            size="lg"
            className="h-11 rounded-full px-7 font-bold"
            disabled={publishing}
            aria-busy={publishing || undefined}
            onClick={requestPublish}
          >
            <PublishButtonLabel publishing={publishing} label="Publish" />
          </Button>
        </div>
      </div>
    </header>
  )
}
