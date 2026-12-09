'use client'

import { RefObject, useCallback, useEffect, useRef, useState } from 'react'

export interface ElementBounding {
  x: number
  y: number
  top: number
  right: number
  bottom: number
  left: number
  width: number
  height: number
  stop(): void
}

type Bounding = Omit<ElementBounding, 'stop'>

function measureBounding(el: HTMLElement | null | undefined): Bounding {
  if (!el) {
    return { x: 0, y: 0, top: 0, right: 0, bottom: 0, left: 0, width: 0, height: 0 }
  }

  const rect = el.getBoundingClientRect()
  return {
    x: rect.x,
    y: rect.y,
    top: rect.top,
    right: rect.right,
    bottom: rect.bottom,
    left: rect.left,
    width: rect.width,
    height: rect.height,
  }
}

export function useElementBounding(targetRef?: RefObject<HTMLElement | null>): ElementBounding {
  const observerRef = useRef<ResizeObserver | null>(null)
  const [bounding, setBounding] = useState<Bounding>(() => measureBounding(null))

  const updateBounding = useCallback(() => {
    setBounding(measureBounding(targetRef?.current))
  }, [targetRef])

  useEffect(() => {
    if (!targetRef?.current) return

    // Measured from the ref here, not through `updateBounding`: the first reading has to land in
    // the same pass as the effect, and a state update read from a ref is the form the
    // `react-hooks/set-state-in-effect` rule accepts.
    setBounding(measureBounding(targetRef.current))

    // Update on resize
    observerRef.current = new ResizeObserver(() => {
      updateBounding()
    })
    observerRef.current.observe(targetRef.current)

    // Update on scroll
    window.addEventListener('scroll', updateBounding, { passive: true })

    // Update on resize
    window.addEventListener('resize', updateBounding, { passive: true })

    return () => {
      observerRef.current?.disconnect()
      observerRef.current = null
      window.removeEventListener('scroll', updateBounding)
      window.removeEventListener('resize', updateBounding)
    }
  }, [targetRef, updateBounding])

  return {
    ...bounding,
    stop: () => {
      observerRef.current?.disconnect()
      observerRef.current = null
      window.removeEventListener('scroll', updateBounding)
      window.removeEventListener('resize', updateBounding)
    },
  }
}
