'use client'

import { normalizeTag } from '@hux/content'
import { useTRPC } from '@hux/trpc/react'
import { keepPreviousData, useQuery } from '@tanstack/react-query'

import { useDebounce } from '@/hooks/use-debounce'

/** How long typing pauses before the field asks the server. */
export const SUGGEST_DEBOUNCE_MS = 150

export interface TagSuggestion {
  slug: string
  name: string
}

export interface SuggestedTagsResult {
  /** What the author typed, normalized: `''` when it holds no tag */
  prefix: string
  /** Catalog tags that start with `prefix` */
  suggestions: TagSuggestion[]
  /** The request for `prefix` failed. Typing and Create still work. */
  failed: boolean
}

/**
 * Suggestions from `tag.suggest` for what the author is typing.
 *
 * Each normalized prefix is its own query, and only the current one is rendered, so a slow answer
 * for an older prefix never replaces a newer one. While the current prefix is loading, the last
 * answer stays on screen, filtered to the current prefix: tags that start with the longer prefix
 * are a subset of those that start with the shorter one, so what stays is still correct.
 */
export function useSuggestedTags(text: string): SuggestedTagsResult {
  const trpc = useTRPC()
  const prefix = normalizeTag(text)
  const debounced = useDebounce(prefix, SUGGEST_DEBOUNCE_MS)

  const query = useQuery(
    trpc.tag.suggest.queryOptions(
      { query: debounced },
      { enabled: debounced !== '', placeholderData: keepPreviousData },
    ),
  )

  if (prefix === '') return { prefix, suggestions: [], failed: false }

  const suggestions = (query.data ?? []).filter((tag) => tag.slug.startsWith(prefix))
  const failed = debounced === prefix && query.isError

  return { prefix, suggestions, failed }
}
