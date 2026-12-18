'use client'

import { Check, CircleDashed } from 'lucide-react'

import { useTextEditor } from '@/compositions/editor'
import { useChosenSpace } from '@/compositions/editor/use-spaces'
import { cn } from '@/lib/utils'

interface ChecklistMarkProps {
  done: boolean
}

function ChecklistMark({ done }: ChecklistMarkProps) {
  if (done) {
    return (
      <span
        className="flex size-5 shrink-0 items-center justify-center rounded-full bg-emerald-950 text-emerald-300"
        aria-hidden
      >
        <Check className="size-3" strokeWidth={3} />
      </span>
    )
  }

  return <CircleDashed className="text-muted-foreground size-5 shrink-0" aria-hidden />
}

function tagLabel(count: number) {
  if (count === 0) return 'Tags'
  if (count === 1) return '1 tag added'
  return `${count} tags added`
}

interface PublishChecklistProps {
  className?: string
}

export function PublishChecklist({ className }: PublishChecklistProps) {
  const { draft } = useTextEditor()
  const chosen = useChosenSpace()
  const space = chosen.kind === 'chosen' ? chosen.space : undefined
  const rows = [
    {
      id: 'title',
      done: draft.title.trim().length > 0 && draft.subtitle.trim().length > 0,
      label: 'Title and subtitle added',
    },
    {
      id: 'space',
      done: space !== undefined,
      label: space ? `Space: ${space.name}` : 'Space',
    },
    {
      id: 'tags',
      done: draft.tags.length > 0,
      label: tagLabel(draft.tags.length),
    },
    {
      id: 'cover',
      done: draft.coverUrl !== null,
      label: 'Cover image (optional)',
    },
  ]

  return (
    <section className={cn('flex flex-col gap-3', className)}>
      <h2 className="text-sm font-semibold">Before you publish</h2>
      <ul className="flex flex-col gap-2">
        {rows.map((row) => (
          <li key={row.id} className="flex items-center gap-2 text-sm">
            <ChecklistMark done={row.done} />
            <span>{row.label}</span>
          </li>
        ))}
      </ul>
    </section>
  )
}
