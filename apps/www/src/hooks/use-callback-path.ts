'use client'

import { usePathname, useSearchParams } from 'next/navigation'

import { getCallbackPath } from '@/lib/links'

/**
 * The path and query the browser is on now, to come back to after signing in or up.
 *
 * Read on the client because the error pages are sent with the page that came before them: a
 * callback built on the server from that request would point back to that earlier page after a
 * client navigation.
 */
export function useCallbackPath() {
  const pathname = usePathname()
  const searchParams = useSearchParams()

  return getCallbackPath(pathname, searchParams.toString())
}
