'use client'

import { ReactNode, Ref, createContext, use } from 'react'

import { Discriminate } from '@/lib/types'

import { BottomBar, BottomBarProps } from './BottomBar'
import { TopBar, TopBarProps } from './TopBar'

interface AppBarSlotBaseProps {
  children?: ReactNode
  ref?: Ref<HTMLElement>
}

type ForwardedProps<S extends AppBarSlotKey> = {
  topbar: Omit<TopBarProps, 'slot'> & Discriminate<S, 'slot'>
  bottombar: Omit<BottomBarProps, 'slot'> & Discriminate<S, 'slot'>
  'bottombar-lg': Omit<BottomBarProps, 'slot'> & Discriminate<S, 'slot'>
}[S]

export type AppBarSlotKey = 'topbar' | 'bottombar' | 'bottombar-lg'

export type AppBarSlotProps<S extends AppBarSlotKey> = AppBarSlotBaseProps & ForwardedProps<S>

/**
 * Set by an `AppBarPassthrough` for the `AppBarSlot` inside it. Its `bar` ref takes the place of the
 * slot's own `ref`, even when it is undefined, so the provider measures only the bar that
 * passthrough chose for the current breakpoint.
 */
export const AppBarSlotRefContext = createContext<{ bar: Ref<HTMLElement> | undefined } | null>(
  null,
)

export function AppBarSlot<S extends AppBarSlotKey>(props: AppBarSlotProps<S>) {
  const passthrough = use(AppBarSlotRefContext)

  if (props.slot === 'topbar') {
    const { slot, children, ref, ...rest } = props

    return (
      <TopBar id={slot} ref={passthrough ? passthrough.bar : ref} {...rest}>
        {children}
      </TopBar>
    )
  }

  const { slot, children, ref, ...rest } = props

  return (
    <BottomBar id={slot} ref={passthrough ? passthrough.bar : ref} {...rest}>
      {children}
    </BottomBar>
  )
}
