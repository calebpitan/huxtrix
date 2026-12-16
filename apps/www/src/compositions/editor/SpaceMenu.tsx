'use client'

import { type ReactNode, useMemo, useState } from 'react'

import { Check } from 'lucide-react'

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
import { channelChoices } from './space-choices'

const FREQUENT_LIMIT = 20

interface ChannelMenuProps {
  align?: 'start' | 'center' | 'end'
  children: ReactNode | ((open: boolean) => ReactNode)
}

export function ChannelMenu({ align = 'start', children }: ChannelMenuProps) {
  const { draft, updateDraft } = useTextEditor()
  const [open, setOpen] = useState(false)
  const [search, setSearch] = useState('')

  const items = useMemo(() => {
    const query = search.trim().toLowerCase()
    if (!query) return channelChoices.slice(0, FREQUENT_LIMIT)
    return channelChoices.filter((choice) => choice.name.toLowerCase().includes(query))
  }, [search])

  const handleOpenChange = (next: boolean) => {
    setOpen(next)
    if (!next) setSearch('')
  }

  const handleSelect = (channelId: string) => {
    updateDraft({ channelId })
    handleOpenChange(false)
  }

  const trigger = typeof children === 'function' ? children(open) : children

  return (
    <Popover open={open} onOpenChange={handleOpenChange}>
      <PopoverTrigger asChild>{trigger}</PopoverTrigger>
      <PopoverContent align={align} className="w-72 p-0">
        <Command className="bg-transparent" shouldFilter={false}>
          <CommandInput value={search} onValueChange={setSearch} placeholder="Search channels" />
          <CommandEmpty>No channel found.</CommandEmpty>
          <CommandList>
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
                        choice.id === draft.channelId ? 'opacity-100' : 'opacity-0',
                      )}
                    />
                  </CommandItem>
                )
              })}
            </CommandGroup>
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  )
}
