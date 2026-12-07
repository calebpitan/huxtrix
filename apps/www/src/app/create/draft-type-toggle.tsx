'use client'

import { type KeyboardEvent, type Ref, useRef } from 'react'

import { FileText, PenLine } from 'lucide-react'

import { Button } from '@/components/ui/button'
import { type DraftType, useTextEditor } from '@/compositions/editor'
import { cn } from '@/lib/utils'

interface DraftTypeChoice {
  value: DraftType
  label: string
  icon: typeof PenLine
}

const draftTypes: DraftTypeChoice[] = [
  { value: 'post', label: 'Post', icon: PenLine },
  { value: 'article', label: 'Article', icon: FileText },
]

export function DraftTypeToggle() {
  const editor = useTextEditor()
  const itemRefs = useRef<Partial<Record<DraftType, HTMLButtonElement | null>>>({})
  const { draft, state } = editor

  const handleSelect = (type: DraftType) => {
    if (type === draft.type) return
    if (type === 'post' && state.mode === 'preview') editor.toggleMode()
    editor.updateDraft({ type })
  }

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const index = draftTypes.findIndex((option) => option.value === draft.type)
    const next =
      event.key === 'ArrowRight' || event.key === 'ArrowDown'
        ? draftTypes[(index + 1) % draftTypes.length]
        : event.key === 'ArrowLeft' || event.key === 'ArrowUp'
          ? draftTypes[(index - 1 + draftTypes.length) % draftTypes.length]
          : null

    if (!next) return

    event.preventDefault()
    itemRefs.current[next.value]?.focus()
    handleSelect(next.value)
  }

  return (
    <div
      role="radiogroup"
      aria-label="Draft type"
      className="bg-muted/40 border-1 inline-flex shrink-0 items-center rounded-full p-1"
      onKeyDown={handleKeyDown}
    >
      {draftTypes.map((option) => (
        <DraftTypeOption
          key={option.value}
          ref={(node: HTMLButtonElement | null) => {
            itemRefs.current[option.value] = node
          }}
          option={option}
          checked={draft.type === option.value}
          onSelect={handleSelect}
        />
      ))}
    </div>
  )
}

interface DraftTypeOptionProps {
  ref: Ref<HTMLButtonElement>
  option: DraftTypeChoice
  checked: boolean
  onSelect: (type: DraftType) => void
}

function DraftTypeOption({ ref, option, checked, onSelect }: DraftTypeOptionProps) {
  const Icon = option.icon

  const handleClick = () => {
    onSelect(option.value)
  }

  return (
    <Button
      ref={ref}
      type="button"
      role="radio"
      aria-checked={checked}
      tabIndex={checked ? 0 : -1}
      size="lg"
      variant={checked ? 'default' : 'ghost'}
      className={cn('rounded-full font-bold', !checked && 'text-muted-foreground')}
      onClick={handleClick}
    >
      <Icon aria-hidden />
      {option.label}
    </Button>
  )
}
