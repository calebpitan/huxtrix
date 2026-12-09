'use client'

import { ReactNode, useEffect, useRef, useState } from 'react'

import { createPortal } from 'react-dom'

import type { AppBarSlotKey } from './AppBarSlot'

export interface AppBarPortalProps {
  children: ReactNode
  slots: AppBarSlotKey | AppBarSlotKey[]
}

export function AppBarPortal(props: AppBarPortalProps) {
  const [mounted, setMounted] = useState(false)
  const containerRef = useRef<Element[]>([])

  useEffect(() => {
    if (Array.isArray(props.slots)) {
      containerRef.current = props.slots
        .map((s) => document.querySelector(`#${s}`))
        .filter((el) => el !== null)
    } else {
      const element = document.querySelector(`#${props.slots}`)
      containerRef.current = element ? [element] : containerRef.current
    }
    setMounted(true)
  }, [props.slots])

  return mounted ? containerRef.current.map((node) => createPortal(props.children, node)) : null
}
