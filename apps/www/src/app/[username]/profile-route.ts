import 'server-only'

import { cache } from 'react'

import { getUserByUsername } from '@/lib/datasource/user'

/**
 * The profile at `/<username>`, read once per request: `generateMetadata` and the page share it
 * through React's `cache`, so `user.getByUsername` is called at most once.
 */
export const readProfile = cache((username: string) => getUserByUsername(username))
