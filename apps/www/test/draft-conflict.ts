import { BODY_FORMAT } from '@hux/content'

import type { SavedCopy } from '@/compositions/editor/conflict-copy'
import type { SaveOutcome } from '@/compositions/editor/draft-save-queue'

/** When the saved copy of these tests was last changed. */
export const COPY_UPDATED_AT = new Date('2026-12-18T09:30:00.000Z')

/** One paragraph of `text`, as the server stores it. */
export function storedBody(...texts: string[]): Record<string, unknown>[] {
  return texts.map((text) => ({ type: 'p', children: [{ text }] }))
}

/** A saved copy as `draft.save` answers a conflict with it. */
export function savedCopy(id: string, overrides: Partial<SavedCopy> = {}): SavedCopy {
  return {
    id,
    revision: 5,
    type: 'article',
    title: 'Saved title',
    subtitle: '',
    body: storedBody('Saved text'),
    bodyFormat: BODY_FORMAT,
    spaceId: null,
    coverAssetId: null,
    media: [],
    tags: [],
    visibility: 'everyone',
    rewardsEnabled: true,
    createdAt: new Date('2026-12-18T08:00:00.000Z'),
    updatedAt: COPY_UPDATED_AT,
    ...overrides,
  }
}

/** The transport's answer to a save that met `copy`. */
export function conflictWith(copy: SavedCopy): SaveOutcome {
  return { kind: 'refused', reason: 'conflict', conflict: copy }
}
