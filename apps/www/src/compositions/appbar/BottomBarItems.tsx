'use client'

import { ComponentProps, ReactNode } from 'react'

import { cva } from 'class-variance-authority'
import Link from 'next/link'
import { usePathname } from 'next/navigation'

import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar'
import { Button } from '@/components/ui/button'
import type { NavAvatar } from '@/compositions/data/nav-items'

interface Item {
  /** `tab` is an icon link, `action` the Create pill, `avatar` the profile slot. */
  kind: 'tab' | 'action' | 'avatar'
  href: string
  isActive: boolean
  /** The link's accessible name; the bar is icon-only. */
  label: string
  icon: ReactNode
  /** For the `avatar` kind. Without one (signed out) the slot shows `icon`. */
  avatar?: NavAvatar | null
}

export interface BottomBarItemsProps extends Omit<ComponentProps<'ul'>, 'children'> {
  items: Item[]
}

const variants = cva('', {
  variants: {
    component: {
      list: `supports-backdrop-filter:bg-muted/60 border-border/50 safe-area-b-1 flex w-full items-center justify-between border-t py-1 backdrop-blur-xl md:mx-auto md:mb-6 md:w-auto md:max-w-2xl md:justify-center md:gap-12 md:rounded-full md:border-[0.5px] md:px-8 md:py-1.5 md:shadow-[0_4px_20px_-4px_rgba(0,0,0,0.1)]`,
      item: 'flex flex-1 items-center justify-center md:flex-initial',
      link: 'hover:text-primary flex h-12 min-w-12 items-center justify-center transition-colors',
      // `!` beats Button's own `[&_svg:not([class*='size-'])]:size-4` inside the Create pill.
      icon: '[&>svg]:size-[22px]! flex',
      action: 'rounded-full',
      avatar: 'size-7 border-[1.5px] transition-colors',
      initials: 'bg-foreground/15 text-foreground text-[11px] font-bold',
    },
    active: { true: '', false: '' },
  },
  compoundVariants: [
    {
      component: 'link',
      active: true,
      className: 'text-foreground',
    },
    {
      component: 'link',
      active: false,
      className: 'text-foreground/50',
    },
    {
      component: 'avatar',
      active: true,
      className: 'border-foreground',
    },
    {
      component: 'avatar',
      active: false,
      className: 'border-foreground/20',
    },
  ],
})

export function BottomBarItems({ items }: BottomBarItemsProps) {
  const pathname = usePathname()

  return (
    <ul className={variants({ component: 'list' })}>
      {items.map((item) => {
        const active = item.href === pathname
        const icon = (
          <span className={variants({ component: 'icon' })} aria-hidden="true">
            {item.icon}
          </span>
        )

        if (item.kind === 'action') {
          return (
            <li key={item.href} className={variants({ component: 'item' })}>
              <Button asChild size="lg" className={variants({ component: 'action' })}>
                <Link href={item.href} aria-label={item.label}>
                  {icon}
                </Link>
              </Button>
            </li>
          )
        }

        return (
          <li key={item.href} className={variants({ component: 'item' })}>
            <Link
              href={item.href}
              aria-label={item.label}
              aria-current={active ? 'page' : undefined}
              className={variants({ component: 'link', active })}
            >
              {item.kind === 'avatar' && item.avatar ? (
                <Avatar aria-hidden="true" className={variants({ component: 'avatar', active })}>
                  {item.avatar.image && <AvatarImage src={item.avatar.image} alt="" />}
                  <AvatarFallback className={variants({ component: 'initials' })}>
                    {item.avatar.initials}
                  </AvatarFallback>
                </Avatar>
              ) : (
                icon
              )}
            </Link>
          </li>
        )
      })}
    </ul>
  )
}
