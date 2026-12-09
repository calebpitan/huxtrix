'use client'

import { RefObject, useCallback, useEffect, useMemo, useRef, useState } from 'react'

export interface ElementSize {
  width: number
  height: number
  stop(): void
  refresh(): void
}

type Size = Omit<ElementSize, 'stop' | 'refresh'>

function measureSize(el: HTMLElement | null | undefined): Size {
  if (!el) return { width: 0, height: 0 }
  const { width, height } = el.getBoundingClientRect()
  return { width, height }
}

export function useElementSize(targetRef?: RefObject<HTMLElement | null>): ElementSize {
  const observerRef = useRef<ResizeObserver | null>(null)
  const [size, setSize] = useState<Size>({ width: 0, height: 0 })

  const updateSize = useCallback(() => {
    setSize(measureSize(targetRef?.current))
  }, [targetRef])

  useEffect(() => {
    if (!targetRef?.current) return

    // Measured from the ref here, not through `updateSize`: the first reading has to land in the
    // same pass as the effect, and a state update read from a ref is the form the
    // `react-hooks/set-state-in-effect` rule accepts.
    setSize(measureSize(targetRef.current))

    observerRef.current = new ResizeObserver(() => {
      updateSize()
    })

    observerRef.current.observe(targetRef.current)

    return () => {
      observerRef.current?.disconnect()
      observerRef.current = null
    }
  }, [targetRef, updateSize])

  return useMemo(() => {
    return {
      width: size.width,
      height: size.height,
      stop: () => {
        observerRef.current?.disconnect()
        observerRef.current = null
      },
      refresh: () => updateSize(),
    }
  }, [size.height, size.width, updateSize])
}
