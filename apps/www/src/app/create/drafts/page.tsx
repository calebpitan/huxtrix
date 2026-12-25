import type { Metadata } from 'next'

import { signedInMetadata } from '../sign-in'
import { DraftsList } from './DraftsList'

/** The drafts page's metadata. */
export const draftsMetadata: Metadata = {
  title: 'Drafts — Huxtrix',
  description: 'Every draft you have not published yet',
}

export function generateMetadata() {
  return signedInMetadata(draftsMetadata)
}

/**
 * `/create/drafts`, a fixed segment beside `[draftId]`. The create layout keeps a signed-out
 * visitor out (the 401 page) and reads the list with the page, so it shows in the first render.
 */
export default function CreateDraftsPage() {
  return <DraftsList />
}
