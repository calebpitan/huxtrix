import { useCallback, useEffect, useRef, useState } from 'react'

type FrameCallback = (deltaTime: number) => void
type FrameCallbackFn = (callback: FrameCallback) => void

export function useAnimationFrame(): FrameCallbackFn
export function useAnimationFrame(callback: FrameCallback): FrameCallbackFn
export function useAnimationFrame(callback: FrameCallback | null = null): FrameCallbackFn {
  const frameIdRef = useRef<number>(0)
  // A function handed to `useState` or its setter is called as an initializer or updater, and its
  // return value is what gets stored. Wrapping the callback stores the callback itself.
  const [task, setTask] = useState<FrameCallback | null>(() => callback)

  useEffect(() => {
    if (!task) return
    frameIdRef.current = requestAnimationFrame(task)
    return () => cancelAnimationFrame(frameIdRef.current)
  }, [task])

  return useCallback((callback: FrameCallback) => setTask(() => callback), [])
}
