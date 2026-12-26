'use client'

import { type KeyboardEvent, useLayoutEffect, useRef, useState } from 'react'

import { TAG_LIMIT, TAG_MAX_LENGTH, normalizeTag, sameTag } from '@hux/content'

import { Command as CommandPrimitive } from 'cmdk'
import { X } from 'lucide-react'

import { Button } from '@/components/ui/button'
import { Command, CommandItem, CommandList } from '@/components/ui/command'
import { useTextEditor } from '@/compositions/editor/TextEditorProvider'
import { cn } from '@/lib/utils'

import { PublishFieldProblems } from './PublishFieldProblems'
import { usePublishField } from './request'
import { useSuggestedTags } from './use-suggested-tags'

/** Keys cmdk uses to move the highlight between rows. */
function movesHighlight(event: KeyboardEvent<HTMLInputElement>) {
  if (['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return true
  return event.ctrlKey && ['n', 'j', 'p', 'k'].includes(event.key)
}

export function PublishTagsField() {
  const { draft, updateDraft } = useTextEditor()
  const inputRef = useRef<HTMLInputElement>(null)
  const [query, setQuery] = useState('')
  // Tags made this session that the catalog does not hold yet. They stay suggestable.
  const [created, setCreated] = useState<string[]>(() => [...draft.tags])
  const [overLimit, setOverLimit] = useState(false)
  const publishProblem = usePublishField('tags', () => inputRef.current?.focus())
  const { prefix, suggestions, failed } = useSuggestedTags(query)
  const count = draft.tags.length
  const chosen = (tag: string) => draft.tags.some((selected) => sameTag(selected, tag))
  const catalogMatches = suggestions.map((tag) => tag.slug)
  const createdMatches = created.filter(
    (tag) => tag.startsWith(prefix) && !catalogMatches.includes(tag),
  )
  const matches = prefix ? [...catalogMatches, ...createdMatches].filter((tag) => !chosen(tag)) : []
  const labels = new Map(suggestions.map((tag) => [tag.slug, tag.name]))
  const exact = catalogMatches.includes(prefix) || created.includes(prefix) || chosen(prefix)
  const showCreate = prefix.length > 0 && !exact
  const open = !overLimit && prefix.length > 0 && (matches.length > 0 || showCreate || failed)
  const createValue = `create:${prefix}`
  const rows = showCreate ? [...matches, createValue] : matches
  const rowsKey = rows.join('\n')

  // The highlighted row, which Enter chooses. cmdk moves it to the first row only when the typed
  // text changes, and suggestions arrive later, so the field keeps it here: whenever the rows
  // change, the first row is highlighted, unless the author has moved the highlight since their
  // last keystroke and their row is still there.
  const [highlight, setHighlight] = useState('')
  const [authorMoved, setAuthorMoved] = useState(false)
  const [shownRows, setShownRows] = useState(rowsKey)
  if (shownRows !== rowsKey) {
    setShownRows(rowsKey)
    if (!authorMoved || !rows.includes(highlight)) setHighlight(rows[0] ?? '')
  }

  function addTag(raw: string) {
    const tag = normalizeTag(raw)
    if (!tag) return
    if (draft.tags.length >= TAG_LIMIT) {
      setOverLimit(true)
      setQuery('')
      return
    }

    setOverLimit(false)
    if (chosen(tag)) {
      setQuery('')
      return
    }

    if (!catalogMatches.includes(tag) && !created.includes(tag)) {
      setCreated((current) => [...current, tag])
    }
    updateDraft({ tags: [...draft.tags, tag] })
    setQuery('')
  }

  function removeTag(tag: string) {
    setOverLimit(false)
    updateDraft({ tags: draft.tags.filter((item) => item !== tag) })
  }

  useLayoutEffect(() => {
    inputRef.current?.setAttribute('aria-expanded', open ? 'true' : 'false')
  }, [open])

  const handleValueChange = (next: string) => {
    setAuthorMoved(false)
    const splitAt = next.search(/\s/)
    if (splitAt === -1) {
      setQuery(next)
      return
    }

    addTag(next.slice(0, splitAt))
    setQuery(next.slice(splitAt).trim())
  }

  const handleKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (movesHighlight(event)) {
      setAuthorMoved(true)
      return
    }
    if (event.key !== ' ') return
    event.preventDefault()
    event.stopPropagation()
    addTag(query)
  }

  return (
    <section className="flex flex-col gap-3">
      <div className="flex items-baseline justify-between gap-3">
        <h2 className="text-base font-bold">Tags</h2>
        <p className="text-muted-foreground text-sm">
          {count} of {TAG_LIMIT}
        </p>
      </div>
      <p className="text-muted-foreground text-sm">Help people find it beyond the space.</p>

      <Command
        shouldFilter={false}
        value={highlight}
        onValueChange={setHighlight}
        className="relative h-auto overflow-visible bg-transparent"
      >
        <div
          className={cn(
            'border-input relative flex min-h-11 flex-wrap items-center gap-2 rounded-full border px-2 py-1.5',
            overLimit && 'border-destructive',
          )}
          onClick={() => inputRef.current?.focus()}
        >
          {draft.tags.map((tag) => (
            <span key={tag} className="bg-muted inline-flex items-center rounded-full ps-3 text-sm">
              {tag}
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="rounded-full"
                aria-label={`Remove ${tag}`}
                onClick={() => removeTag(tag)}
              >
                <X className="size-3" />
              </Button>
            </span>
          ))}
          <CommandPrimitive.Input
            ref={inputRef}
            value={query}
            onValueChange={handleValueChange}
            onKeyDown={handleKeyDown}
            placeholder="Add a tag"
            maxLength={TAG_MAX_LENGTH}
            aria-label="Add a tag"
            role="combobox"
            aria-expanded={open}
            aria-controls="publish-tag-list"
            aria-autocomplete="list"
            aria-invalid={overLimit || publishProblem.invalid || undefined}
            aria-describedby={
              [overLimit ? 'publish-tag-limit' : null, publishProblem.describedBy]
                .filter(Boolean)
                .join(' ') || undefined
            }
            className="placeholder:text-muted-foreground min-w-28 flex-1 bg-transparent text-sm outline-none"
          />
        </div>

        {open ? (
          <div
            className="bg-popover absolute left-0 top-full z-50 mt-2 w-full rounded-md border shadow-md"
            onMouseDown={(event) => event.preventDefault()}
            onPointerMove={() => setAuthorMoved(true)}
          >
            <CommandList id="publish-tag-list">
              {matches.map((tag) => (
                <CommandItem key={tag} value={tag} onSelect={() => addTag(tag)}>
                  {labels.get(tag) ?? tag}
                </CommandItem>
              ))}
              {showCreate ? (
                <CommandItem value={createValue} onSelect={() => addTag(prefix)}>
                  Create &quot;{prefix}&quot;
                </CommandItem>
              ) : null}
            </CommandList>
            {failed ? (
              <p role="status" className="text-muted-foreground px-2 py-1.5 text-sm">
                Suggestions unavailable
              </p>
            ) : null}
          </div>
        ) : null}
      </Command>

      <PublishFieldProblems field="tags" />
      {overLimit ? (
        <p id="publish-tag-limit" role="alert" className="text-destructive text-sm">
          You can add up to {TAG_LIMIT} tags.
        </p>
      ) : null}
    </section>
  )
}
