import 'server-only'

import { headers } from 'next/headers'

/**
 * The segments of a path, split on `/` first and then each decoded, so an encoded slash (`%2F`)
 * stays inside its segment. A segment with a malformed escape is `''`.
 */
export function pathSegments(pathname: string): string[] {
  return pathname
    .split('/')
    .slice(1)
    .map((segment) => {
      try {
        return decodeURIComponent(segment)
      } catch {
        return ''
      }
    })
}

/**
 * The decoded segments of the path being rendered. A not-found file gets no params, so it reads
 * them from the `x-pathname` header that `proxy.ts` sets.
 */
export async function readPathSegments(): Promise<string[]> {
  return pathSegments((await headers()).get('x-pathname') ?? '')
}
