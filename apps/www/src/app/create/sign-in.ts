import 'server-only'

import type { Metadata } from 'next'
import { unauthorized } from 'next/navigation'

import { unauthorizedMetadata } from '@/compositions/error/metadata'
import { getSession } from '@/lib/auth/server'

/**
 * Whether someone is signed in. The one check behind the create routes' 401: it keeps a
 * signed-out visitor out of an editor that cannot save. It is not the security boundary; every
 * draft procedure checks the session itself.
 */
async function isSignedIn() {
  return (await getSession()) !== null
}

/**
 * Shows the 401 page in place of the create routes when no one is signed in; answers the signed-in
 * account's id otherwise (the browser's recovery copies are kept per account).
 */
export async function requireSignIn(): Promise<string> {
  const session = await getSession()
  if (session === null) unauthorized()
  return session.user.id
}

/**
 * A create page's metadata, or the 401 page's when no one is signed in. A page's own title would
 * otherwise replace "Sign in needed" in the browser, because the layout's `unauthorized()` does not
 * stop the page's metadata from being resolved.
 */
export async function signedInMetadata(metadata: Metadata): Promise<Metadata> {
  return (await isSignedIn()) ? metadata : unauthorizedMetadata
}
