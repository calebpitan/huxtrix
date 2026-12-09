'use client'

import { RefObject, useCallback, useEffect, useMemo, useRef, useState } from 'react'

export interface ElementSize {
  width: number
  height: number
  stop(): void
  refresh(): void
}

export function useElementSize(target?: RefObject<HTMLElement | null>): ElementSize {
  const observerRef = useRef<ResizeObserver | null>(null)
  const [size, setSize] = useState<Omit<ElementSize, 'stop' | 'refresh'>>({
    width: 0,
    height: 0,
  })

  const updateSize = useCallback(() => {
    const el = target?.current
    if (!el) {
      setSize({ width: 0, height: 0 })
      return
    }

    const { width, height } = el.getBoundingClientRect()
    setSize({ width, height })
  }, [target])

  useEffect(() => {
    if (!target?.current) return

    updateSize()

    observerRef.current = new ResizeObserver(() => {
      updateSize()
    })

    observerRef.current.observe(target.current)

    return () => {
      observerRef.current?.disconnect()
      observerRef.current = null
    }
  }, [target, updateSize])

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
