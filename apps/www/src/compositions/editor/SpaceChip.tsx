'use client'

import { ChevronDown } from 'lucide-react'

import { Button } from '@/components/ui/button'

import { SpaceMenu } from './SpaceMenu'
import { useTextEditor } from './TextEditorProvider'
import { spaceChoice } from './space-choices'

export function SpaceChip() {
  const { draft } = useTextEditor()
  const selected = spaceChoice(draft.spaceId)
  const SelectedIcon = selected?.icon

  return (
    <SpaceMenu>
      {(open) => (
        <Button
          variant="outline"
          size="lg"
          className="rounded-full bg-transparent shadow-none dark:bg-transparent"
          aria-expanded={open}
          role="combobox"
        >
          {SelectedIcon ? <SelectedIcon /> : null}
          {selected ? selected.name : (draft.spaceId ?? 'Choose a channel')}
          <ChevronDown />
        </Button>
      )}
    </SpaceMenu>
  )
}
