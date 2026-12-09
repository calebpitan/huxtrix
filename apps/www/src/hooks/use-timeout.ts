import React from 'react'

import { isFn } from '@/lib/utils'

type TimeoutCallback = (deltaTime?: number) => void
type TimeoutCallbackFn = (callback: TimeoutCallback) => void

export function useTimeout(): TimeoutCallbackFn
export function useTimeout(interval: number): TimeoutCallbackFn
export function useTimeout(callback: TimeoutCallback, interval: number): TimeoutCallbackFn
export function useTimeout(
  callbackOrInterval: TimeoutCallback | number | null = null,
  interval?: number,
): TimeoutCallbackFn {
  const idRef = React.useRef<NodeJS.Timeout>(null)
  const callback = isFn(callbackOrInterval) ? callbackOrInterval : null
  const timeout = typeof callbackOrInterval === 'number' ? callbackOrInterval : interval
  const [task, setTask] = React.useState<Record<'fn', TimeoutCallback | null>>({ fn: callback })

  React.useEffect(() => {
    const fn = task.fn
    if (!fn) return
    idRef.current = setTimeout(() => fn(timeout), timeout)
    return () => {
      void (idRef.current !== null && clearTimeout(idRef.current))
    }
  }, [task, timeout])

  return React.useCallback((callback: TimeoutCallback) => setTask({ fn: callback }), [])
}
