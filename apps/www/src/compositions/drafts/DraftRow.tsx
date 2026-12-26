'use client'

import type { Ref } from 'react'

import { Trash2 } from 'lucide-react'
import Link from 'next/link'

import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'

import { EditedTime } from './EditedTime'
import { draftLabel, draftName } from './draft-label'
import type { DraftListItem } from './draft-list'

export interface DraftRowProps {
  draft: DraftListItem
  /** Called as the row's link is followed, before the navigation */
  onOpen?: (draft: DraftListItem) => void
  /** Shows a delete button that calls this; the side panel has none */
  onDelete?: (draft: DraftListItem) => void
  /** A delete of this draft is waiting on the server: the row's controls are off */
  deleting?: boolean
  /** Why the last delete of this draft failed, shown under it */
  error?: string | null
  /** The delete button, to give focus back to when its dialog closes */
  deleteRef?: Ref<HTMLButtonElement>
  className?: string
}

/**
 * One draft in a list: its title (or "Untitled", or "Short post") and when it was last edited, as
 * a link to `/create/<id>`, with an optional delete button that names the draft. Renders the
 * `<li>`; the list around it is the caller's `<ul>`.
 */
export function DraftRow({
  draft,
  onOpen,
  onDelete,
  deleting = false,
  error,
  deleteRef,
  className,
}: DraftRowProps) {
  const label = draftLabel(draft)
  const untitled = draft.type === 'article' && !draft.title.trim()

  const handleOpen = () => onOpen?.(draft)
  const handleDelete = () => onDelete?.(draft)

  return (
    <li className={cn('flex min-w-0 flex-col', className)} aria-busy={deleting || undefined}>
      <div className="flex min-w-0 items-start gap-2">
        <Link
          href={`/create/${draft.id}`}
          onClick={handleOpen}
          aria-disabled={deleting || undefined}
          className={cn(
            'hover:bg-accent flex min-w-0 flex-1 flex-col gap-0.5 rounded-md px-2 py-1.5',
            deleting && 'pointer-events-none opacity-60',
          )}
        >
          <span
            dir="auto"
            className={cn(
              'line-clamp-2 min-w-0 text-sm font-medium [overflow-wrap:anywhere]',
              untitled || draft.type === 'post' ? 'text-muted-foreground' : 'text-foreground',
            )}
          >
            {label}
          </span>
          {/* Read between the title and the time, so the link's name is not run together. */}
          <span className="sr-only">, </span>
          <EditedTime className="text-muted-foreground text-xs" updatedAt={draft.updatedAt} />
        </Link>

        {onDelete ? (
          <Button
            ref={deleteRef}
            type="button"
            variant="ghost"
            size="icon"
            // 44 px to touch below lg, the icon size from lg.
            className="size-11 shrink-0 lg:size-9"
            disabled={deleting}
            aria-label={`Delete ${draftName(draft)}`}
            onClick={handleDelete}
          >
            <Trash2 aria-hidden />
          </Button>
        ) : null}
      </div>

      {deleting ? <p className="text-muted-foreground px-2 text-xs">Deleting…</p> : null}
      {error ? (
        <p role="alert" className="text-destructive px-2 text-xs">
          {error}
        </p>
      ) : null}
    </li>
  )
}
