import { normalizeTag } from '@hux/content'

import { Effect } from 'effect'

import { TagReadEntityMapper } from '../../entities/tag'
import { TagRepositoryDep } from '../injection'

/** The most tags `tag.suggest` returns. */
export const TAG_SUGGEST_LIMIT = 10

/**
 * Catalog tags whose slug starts with what the author typed. The text goes through the same rule
 * as the tag field (`normalizeTag`), so `' GIT '` and `'git'` ask for the same tags. Text that holds
 * no tag asks for nothing.
 */
export function suggestTags(query: string) {
  return Effect.gen(function* () {
    const prefix = normalizeTag(query)
    if (prefix === '') return []

    const tags = yield* TagRepositoryDep
    const rows = yield* Effect.promise(() => tags.suggest(prefix, TAG_SUGGEST_LIMIT))
    return rows.map(TagReadEntityMapper.fromAggregate)
  })
}
