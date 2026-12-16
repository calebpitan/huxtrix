'use client'

import { type KeyboardEvent, useRef } from 'react'

import { Check } from 'lucide-react'

import { Button } from '@/components/ui/button'
import { useTextEditor } from '@/compositions/editor'
import { spaceChoices } from '@/compositions/editor/space-choices'

import { usePublishRequest } from './request'

export function PublishSpaceField() {
  const { draft, updateDraft } = useTextEditor()
  const { attempted } = usePublishRequest()
  const itemsRef = useRef<Partial<Record<string, HTMLButtonElement | null>>>({})
  const missing = draft.spaceId === null
  const showError = attempted && missing

  function selectSpace(id: string) {
    updateDraft({ spaceId: id })
  }

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const delta =
      event.key === 'ArrowRight' || event.key === 'ArrowDown'
        ? 1
        : event.key === 'ArrowLeft' || event.key === 'ArrowUp'
          ? -1
          : 0
    if (!delta) return

    event.preventDefault()
    const index = spaceChoices.findIndex((choice) => choice.id === draft.spaceId)
    const nextIndex =
      index === -1
        ? delta > 0
          ? 0
          : spaceChoices.length - 1
        : (index + delta + spaceChoices.length) % spaceChoices.length
    const next = spaceChoices[nextIndex]
    if (!next) return
    itemsRef.current[next.id]?.focus()
    selectSpace(next.id)
  }

  return (
    <section className="flex flex-col gap-3">
      <div className="flex flex-col gap-1">
        <h2 className="text-base font-bold">
          Channel <span className="text-muted-foreground text-sm font-normal">Required</span>
        </h2>
        <p id="publish-space-help" className="text-muted-foreground text-sm">
          Your article appears in this channel&apos;s feed.
        </p>
      </div>

      <div
        role="radiogroup"
        aria-label="Channel"
        aria-invalid={showError || undefined}
        aria-describedby={
          showError ? 'publish-space-help publish-space-error' : 'publish-space-help'
        }
        className="flex flex-wrap gap-2"
        onKeyDown={handleKeyDown}
      >
        {spaceChoices.map((choice, index) => {
          const checked = draft.spaceId === choice.id
          const tabIndex = draft.spaceId === null ? (index === 0 ? 0 : -1) : checked ? 0 : -1

          return (
            <Button
              key={choice.id}
              ref={(node: HTMLButtonElement | null) => {
                itemsRef.current[choice.id] = node
              }}
              type="button"
              role="radio"
              aria-checked={checked}
              tabIndex={tabIndex}
              size="lg"
              variant={checked ? 'default' : 'outline'}
              className="rounded-full font-semibold"
              onClick={() => selectSpace(choice.id)}
            >
              {checked ? <Check aria-hidden /> : null}
              {choice.name}
            </Button>
          )
        })}
      </div>

      {showError ? (
        <p id="publish-space-error" role="alert" className="text-destructive text-sm">
          Choose a channel.
        </p>
      ) : null}
    </section>
  )
}
