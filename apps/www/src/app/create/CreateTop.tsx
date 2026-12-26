'use client'

import { type ReactNode, useLayoutEffect, useRef } from 'react'

interface CreateTopProps {
  /** The page's header, then the notices under it (the save alert, the conflict's lines) */
  children: ReactNode
}

/**
 * The top of a create page: its header and the notices under it, as one block that sticks from
 * `lg` up, where the document scrolls. A notice there (the conflict fallback that stands in for a
 * dialog that must be answered, the line a choice leaves, the save alert) stays in view wherever the
 * page is scrolled. The block's height is the `--create-header-height` the article editor's toolbar
 * sticks under. Below `lg` the page does not scroll, and the block sits in the flow.
 */
export function CreateTop({ children }: CreateTopProps) {
  const topRef = useRef<HTMLDivElement>(null)

  useLayoutEffect(() => {
    const node = topRef.current
    const parent = node?.parentElement
    if (!node || !parent) return

    const apply = () => {
      parent.style.setProperty('--create-header-height', `${node.offsetHeight}px`)
    }

    apply()
    const observer = new ResizeObserver(apply)
    observer.observe(node)

    return () => {
      observer.disconnect()
      parent.style.removeProperty('--create-header-height')
    }
  }, [])

  return (
    <div
      ref={topRef}
      data-component="create-top"
      className="bg-background z-40 w-full shrink-0 lg:sticky lg:top-0"
    >
      {children}
    </div>
  )
}
