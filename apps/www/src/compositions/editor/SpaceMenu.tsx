'use client'

import { type ReactNode, useMemo, useState } from 'react'

import { Check } from 'lucide-react'

import { Button } from '@/components/ui/button'
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from '@/components/ui/command'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { cn } from '@/lib/utils'

import { useTextEditor } from './TextEditorProvider'
import { useSpaces } from './use-spaces'

const FREQUENT_LIMIT = 20

interface SpaceMenuProps {
  align?: 'start' | 'center' | 'end'
  children: ReactNode | ((open: boolean) => ReactNode)
}

export function SpaceMenu({ align = 'start', children }: SpaceMenuProps) {
  const { draft, updateDraft } = useTextEditor()
  const { state, spaces, retry } = useSpaces()
  const [open, setOpen] = useState(false)
  const [search, setSearch] = useState('')

  const items = useMemo(() => {
    const query = search.trim().toLowerCase()
    if (!query) return spaces.slice(0, FREQUENT_LIMIT)
    return spaces.filter((choice) => choice.name.toLowerCase().includes(query))
  }, [search, spaces])

  const handleOpenChange = (next: boolean) => {
    setOpen(next)
    if (!next) setSearch('')
  }

  const handleSelect = (spaceId: string) => {
    updateDraft({ spaceId })
    handleOpenChange(false)
  }

  const trigger = typeof children === 'function' ? children(open) : children

  return (
    <Popover open={open} onOpenChange={handleOpenChange}>
      <PopoverTrigger asChild>{trigger}</PopoverTrigger>
      <PopoverContent align={align} className="w-72 p-0">
        <Command className="bg-transparent" shouldFilter={false}>
          <CommandInput value={search} onValueChange={setSearch} placeholder="Search spaces" />
          {state === 'ready' ? <CommandEmpty>No space found.</CommandEmpty> : null}
          <CommandList aria-busy={state === 'loading' || undefined}>
            {state === 'loading' ? (
              <p role="status" className="text-muted-foreground py-6 text-center text-sm">
                Loading spaces…
              </p>
            ) : null}
            {state === 'error' ? (
              <div role="alert" className="flex flex-col items-center gap-2 py-6 text-sm">
                <p className="text-muted-foreground">Couldn&apos;t load spaces.</p>
                <Button type="button" variant="outline" size="sm" onClick={retry}>
                  Try again
                </Button>
              </div>
            ) : null}
            {state === 'ready' ? (
              <CommandGroup>
                {items.map((choice) => {
                  const Icon = choice.icon

                  return (
                    <CommandItem
                      key={choice.id}
                      value={choice.id}
                      className="supports-[backdrop-filter]:data-[selected=true]:bg-primary/20"
                      onSelect={() => handleSelect(choice.id)}
                    >
                      <Icon />
                      <span className="flex min-w-0 flex-1 flex-col items-start">
                        <span>{choice.name}</span>
                        {choice.members ? (
                          <span className="text-muted-foreground text-xs">{choice.members}</span>
                        ) : null}
                      </span>
                      <Check
                        className={cn(
                          'ml-auto',
                          choice.id === draft.spaceId ? 'opacity-100' : 'opacity-0',
                        )}
                      />
                    </CommandItem>
                  )
                })}
              </CommandGroup>
            ) : null}
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  )
}
