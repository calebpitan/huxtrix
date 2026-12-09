'use client'

import { ReactNode, useState, useSyncExternalStore } from 'react'

import { createPortal } from 'react-dom'

import type { AppBarSlotKey } from './AppBarSlot'

export interface AppBarPortalProps {
  children: ReactNode
  slots: AppBarSlotKey | AppBarSlotKey[]
}

const NO_ELEMENTS: Element[] = []

const subscribe = () => () => undefined
const getServerSnapshot = () => NO_ELEMENTS

/**
 * Looks up the slot elements in the document. It hands back the same array for as long as the
 * lookup finds the same elements, which `useSyncExternalStore` needs from a snapshot.
 */
function createSlotLookup() {
  let found = NO_ELEMENTS

  return (slots: AppBarSlotKey | AppBarSlotKey[]) => {
    const next = [slots]
      .flat()
      .map((slot) => document.querySelector(`#${slot}`))
      .filter((el) => el !== null)

    const unchanged = next.length === found.length && next.every((el, i) => el === found[i])
    if (!unchanged) found = next

    return found
  }
}

export function AppBarPortal(props: AppBarPortalProps) {
  const [lookup] = useState(createSlotLookup)

  // The slots live in the document, outside this component. React reads the server snapshot, no
  // elements, on the server and while hydrating, then reads the document once the tree is mounted.
  const containers = useSyncExternalStore(subscribe, () => lookup(props.slots), getServerSnapshot)

  return containers.map((node) => createPortal(props.children, node))
}
