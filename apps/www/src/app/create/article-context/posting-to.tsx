'use client'

import { Check } from 'lucide-react'

import { Button } from '@/components/ui/button'
import { SpaceMenu } from '@/compositions/editor/SpaceMenu'
import { showsMembersInPanel } from '@/compositions/editor/space-presentation'
import { useChosenSpace } from '@/compositions/editor/use-spaces'

export function PostingTo() {
  const chosen = useChosenSpace()
  const selected = chosen.kind === 'chosen' ? chosen.space : undefined
  const Icon = selected?.icon
  const members = selected && showsMembersInPanel(selected.slug) ? selected.members : undefined

  return (
    <section className="flex flex-col gap-4 py-2">
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-sm font-semibold">Posting to</h2>
        <SpaceMenu align="end">
          <Button
            type="button"
            variant="link"
            size="sm"
            className="h-auto px-0 text-sm font-medium text-cyan-600 dark:text-cyan-300"
          >
            Change
          </Button>
        </SpaceMenu>
      </div>

      {selected ? (
        <div className="flex items-center gap-3">
          <span className="bg-foreground/10 flex size-12 shrink-0 items-center justify-center rounded-full">
            {Icon ? <Icon className="size-4" aria-hidden /> : null}
          </span>
          <span className="min-w-0 flex-1">
            <span className="block text-sm font-semibold">{selected.name}</span>
            {members ? (
              <span className="text-muted-foreground block text-xs">{members}</span>
            ) : null}
          </span>
          <span className="border-primary-foreground text-primary inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full border bg-transparent px-3 text-sm font-medium">
            <Check className="size-4 text-emerald-400" aria-hidden />
            Joined
          </span>
        </div>
      ) : null}
    </section>
  )
}
