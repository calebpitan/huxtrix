'use client'

import { type KeyboardEvent, useRef } from 'react'

import { Check } from 'lucide-react'

import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { useTextEditor } from '@/compositions/editor/TextEditorProvider'
import { resolveChosenSpace } from '@/compositions/editor/chosen-space'
import { useSpaces } from '@/compositions/editor/use-spaces'

import { PublishFieldProblems } from './PublishFieldProblems'
import { usePublishField } from './request'

const SKELETON_PILLS = ['w-20', 'w-16', 'w-24']

export function PublishSpaceField() {
  const { draft, updateDraft } = useTextEditor()
  const { state, spaces, retry } = useSpaces()
  const itemsRef = useRef<Partial<Record<string, HTMLButtonElement | null>>>({})
  const groupRef = useRef<HTMLDivElement>(null)
  const chosen = resolveChosenSpace(draft.spaceId, spaces, state)
  const chosenId = chosen.kind === 'chosen' ? chosen.space.id : null

  const handleFocusAfterRefusal = () => {
    const target = groupRef.current?.querySelector<HTMLElement>('[tabindex="0"]')
    target?.focus()
  }
  const { invalid: showError, describedBy } = usePublishField('space', handleFocusAfterRefusal)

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
    if (!delta || spaces.length === 0) return

    event.preventDefault()
    const index = spaces.findIndex((choice) => choice.id === chosenId)
    const nextIndex =
      index === -1
        ? delta > 0
          ? 0
          : spaces.length - 1
        : (index + delta + spaces.length) % spaces.length
    const next = spaces[nextIndex]
    if (!next) return
    itemsRef.current[next.id]?.focus()
    selectSpace(next.id)
  }

  return (
    <section className="flex flex-col gap-3">
      <div className="flex flex-col gap-1">
        <h2 className="text-base font-bold">
          Space <span className="text-muted-foreground text-sm font-normal">Required</span>
        </h2>
        <p id="publish-space-help" className="text-muted-foreground text-sm">
          Your article appears in this space&apos;s feed.
        </p>
      </div>

      {state === 'error' ? (
        <div role="alert" className="flex flex-wrap items-center gap-3 text-sm">
          <p className="text-muted-foreground">Couldn&apos;t load spaces.</p>
          <Button type="button" variant="outline" size="sm" onClick={retry}>
            Try again
          </Button>
        </div>
      ) : (
        <div
          ref={groupRef}
          role="radiogroup"
          aria-label="Space"
          aria-busy={state === 'loading' || undefined}
          aria-invalid={showError || undefined}
          aria-describedby={showError ? `publish-space-help ${describedBy}` : 'publish-space-help'}
          className="flex flex-wrap gap-2"
          onKeyDown={handleKeyDown}
        >
          {state === 'loading' ? (
            <>
              <span role="status" className="sr-only">
                Loading spaces…
              </span>
              {SKELETON_PILLS.map((width) => (
                <Skeleton key={width} className={`h-10 rounded-full ${width}`} />
              ))}
            </>
          ) : null}

          {state === 'ready' && spaces.length === 0 ? (
            <p className="text-muted-foreground text-sm">No spaces yet.</p>
          ) : null}

          {spaces.map((choice, index) => {
            const checked = chosenId === choice.id
            const tabIndex = chosenId === null ? (index === 0 ? 0 : -1) : checked ? 0 : -1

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
      )}

      <PublishFieldProblems field="space" />
    </section>
  )
}
