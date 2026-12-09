import * as React from 'react'

const subscribe = () => () => undefined
const getSnapshot = () => true
const getServerSnapshot = () => false

/**
 * Whether the component is past server rendering and hydration.
 *
 * `false` on the server and on the render that hydrates server markup, so both produce the same
 * output. `true` on every render after that.
 */
export function useMounted() {
  return React.useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot)
}
