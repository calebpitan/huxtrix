import { useCallback, useSyncExternalStore } from 'react'

const getServerSnapshot = () => false

/**
 * A hook that returns whether the current viewport matches a given media query
 * @param query - The media query to check against
 * @returns boolean indicating if the viewport matches the media query
 */
export function useMediaQuery(query: string): boolean {
  const subscribe = useCallback(
    (onChange: () => void) => {
      const mediaQuery = window.matchMedia(query)
      mediaQuery.addEventListener('change', onChange)
      return () => mediaQuery.removeEventListener('change', onChange)
    },
    [query],
  )

  return useSyncExternalStore(subscribe, () => window.matchMedia(query).matches, getServerSnapshot)
}
