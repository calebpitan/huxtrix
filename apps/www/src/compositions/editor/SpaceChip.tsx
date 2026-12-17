'use client'

import { ChevronDown } from 'lucide-react'

import { Button } from '@/components/ui/button'

import { SpaceMenu } from './SpaceMenu'
import { useChosenSpace } from './use-spaces'

export function SpaceChip() {
  const chosen = useChosenSpace()
  const SelectedIcon = chosen.kind === 'chosen' ? chosen.space.icon : undefined
  const label =
    chosen.kind === 'chosen'
      ? chosen.space.name
      : chosen.kind === 'pending'
        ? 'Loading space…'
        : 'Choose a space'

  return (
    <SpaceMenu>
      {(open) => (
        <Button
          variant="outline"
          size="lg"
          className="rounded-full bg-transparent shadow-none dark:bg-transparent"
          aria-expanded={open}
          aria-busy={chosen.kind === 'pending' || undefined}
          role="combobox"
        >
          {SelectedIcon ? <SelectedIcon /> : null}
          <span className={chosen.kind === 'pending' ? 'text-muted-foreground' : undefined}>
            {label}
          </span>
          <ChevronDown />
        </Button>
      )}
    </SpaceMenu>
  )
}
