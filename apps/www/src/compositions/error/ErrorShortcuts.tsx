import { ComponentProps, useId } from 'react'

import { cva } from 'class-variance-authority'
import Link from 'next/link'

import { ErrorShortcut, errorShortcuts } from '@/compositions/data/error-shortcuts'
import { cn } from '@/lib/utils'

interface ErrorShortcutsProps extends ComponentProps<'nav'> {
  items?: Array<ErrorShortcut>
}

const tones = cva('grid size-9 place-items-center rounded-full [&>svg]:size-[18px]', {
  variants: {
    tone: {
      brand: 'bg-brand/15 text-brand',
      highlight: 'bg-highlight/15 text-highlight',
      neutral: 'bg-foreground/10 text-foreground',
    },
  },
})

/** "Or pick up somewhere else": the shortcut tiles under an error state, from `sm` up. */
export function ErrorShortcuts({
  items = errorShortcuts,
  className,
  ...props
}: ErrorShortcutsProps) {
  const headingId = useId()

  return (
    <nav
      data-component="error-shortcuts"
      aria-labelledby={headingId}
      className={cn(
        'border-border hidden w-full flex-col gap-3.5 border-t pt-7 sm:flex',
        className,
      )}
      {...props}
    >
      <p id={headingId} className="text-foreground text-sm font-semibold">
        Or pick up somewhere else
      </p>

      <ul className="grid grid-cols-3 gap-2.5 text-left">
        {items.map((item) => (
          <li key={item.href} className="flex">
            <Link
              href={item.href}
              className="bg-muted/60 hover:bg-muted focus-visible:ring-ring/50 flex w-full flex-col gap-3 rounded-[18px] p-4 outline-none transition-colors focus-visible:ring-[3px]"
            >
              <span aria-hidden="true" className={tones({ tone: item.tone })}>
                {item.icon}
              </span>

              <span className="flex flex-col gap-0.5">
                <span className="text-foreground text-[15px] font-semibold">{item.label}</span>
                <span className="text-muted-foreground text-[13px]">{item.description}</span>
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  )
}
