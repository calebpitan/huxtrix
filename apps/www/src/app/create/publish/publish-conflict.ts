import { readSavedCopy } from '@/compositions/editor/conflict-copy'
import type { DraftSession } from '@/compositions/editor/draft-store'
import { copyFromSaved } from '@/compositions/editor/loaded-draft'
import type { ImageListing } from '@/lib/uploads/images'

/** What publish says once a `publish-conflict` has loaded the saved copy in place. */
export const PUBLISH_CONFLICT_LOADED =
  'This draft was changed in another tab or on another device. The latest version is shown now. Review it, then publish.'

/**
 * After `post.publish` refused the revision (`publish-conflict`): this tab had nothing unsaved (the
 * flush went through and the pause found nothing), so there is nothing to choose. The saved copy is
 * read and shown in place, as "Use the saved copy" shows it (#72), and the next publish is at its
 * revision. Answers whether it was shown: not when the read fails, when the draft is gone, or when
 * the author changed something since (the next save then meets the conflict and asks).
 */
export async function showLatestAfterPublishConflict(
  session: DraftSession,
  readDraft: (id: string) => Promise<{ status: string; draft?: unknown }>,
  readImages: (id: string) => Promise<ImageListing | null>,
): Promise<boolean> {
  const id = session.getSnapshot().draftId
  if (id === null || session.hasUnsavedChanges) return false
  let answer: { status: string; draft?: unknown }
  try {
    answer = await readDraft(id)
  } catch {
    return false
  }
  const draft = answer.status === 'draft' ? readSavedCopy(answer.draft) : null
  if (draft?.id !== id || session.hasUnsavedChanges) return false
  const result = await session.replaceWithCopy(copyFromSaved(draft), draft.updatedAt)
  // The copy came without its images' listing: they are drawn as unknown, never missing, until read.
  if (result.ok) void session.relistImages(() => readImages(id))
  return result.ok
}
