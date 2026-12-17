'use client'

import { useMemo } from 'react'

import { useTRPC } from '@hux/trpc/react'
import { useQuery } from '@tanstack/react-query'

import { useTextEditor } from './TextEditorProvider'
import {
  type ChosenSpace,
  type SpaceChoice,
  type SpacesState,
  resolveChosenSpace,
} from './chosen-space'
import { spacePresentation } from './space-presentation'

export interface SpacesResult {
  state: SpacesState
  /** The spaces in the order `space.list` sent them, which is the chooser's order */
  spaces: SpaceChoice[]
  /** Asks the server again, after a failure */
  retry: () => void
}

/**
 * The spaces an author can choose from, read from `space.list`. Spaces change only by migration,
 * so the list stays fresh for the life of the tab.
 */
export function useSpaces(): SpacesResult {
  const trpc = useTRPC()
  const query = useQuery(trpc.space.list.queryOptions(undefined, { staleTime: Infinity }))

  const spaces = useMemo(
    () =>
      (query.data ?? []).map((space) => ({
        id: space.id,
        slug: space.slug,
        name: space.name,
        ...spacePresentation(space.slug),
      })),
    [query.data],
  )

  const state: SpacesState = query.data
    ? 'ready'
    : query.isError && !query.isFetching
      ? 'error'
      : 'loading'

  const { refetch } = query
  const retry = () => void refetch()

  return { state, spaces, retry }
}

/** The space the draft is posting to. See {@link resolveChosenSpace}. */
export function useChosenSpace(): ChosenSpace {
  const { draft } = useTextEditor()
  const { spaces, state } = useSpaces()
  return resolveChosenSpace(draft.spaceId, spaces, state)
}
