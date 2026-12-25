import 'server-only'

import { cache } from 'react'

import { ID } from '@hux/datasource'
import { getLogger } from '@hux/logger'
import { type DraftReadEntity, errorReasonOf } from '@hux/trpc'
import { TRPCError } from '@trpc/server'

import type { Metadata } from 'next'
import { notFound, permanentRedirect, redirect, unauthorized } from 'next/navigation'

import type { LoadedDraft, LoadedImages } from '@/compositions/editor/loaded-draft'
import { notFoundMetadata, unauthorizedMetadata } from '@/compositions/error/metadata'
import { getSessionUser } from '@/lib/datasource/user'
import { Links } from '@/lib/links'
import { ServerCallError, classifyRefusal } from '@/lib/trpc/refusal'
import { getServerTRPC } from '@/lib/trpc/server'

import { type CreateRoute, createPaths } from './paths'

/** What `/create/<id>` shows for an id. */
export type DraftRoute =
  /** The signed-in author's draft, as the editor loads it. */
  | { kind: 'draft'; loaded: LoadedDraft }
  /** No one holds the id: an empty editor whose first save creates the draft at this id. */
  | { kind: 'new' }
  /** The author published a post from this id: their post's page. */
  | { kind: 'published'; path: string }
  /** A ULID in another case than upper: the same step of `draftId`, its one spelling. */
  | { kind: 'respelled'; draftId: string }
  /** A malformed id, an id someone else holds, or a published post whose author has no username. */
  | { kind: 'not-found' }
  | { kind: 'signed-out' }

export type OpenDraftRoute = Extract<DraftRoute, { kind: 'draft' | 'new' }>

/** The fields the editor reads; the timestamps stay on the server. */
function loadedFrom(draft: DraftReadEntity, images: LoadedImages | null): LoadedDraft {
  return {
    id: draft.id,
    revision: draft.revision,
    type: draft.type,
    title: draft.title,
    subtitle: draft.subtitle,
    body: draft.body,
    bodyFormat: draft.bodyFormat,
    spaceId: draft.spaceId,
    tags: draft.tags,
    visibility: draft.visibility,
    rewardsEnabled: draft.rewardsEnabled,
    coverAssetId: draft.coverAssetId,
    media: draft.media,
    images,
  }
}

type ServerCaller = ReturnType<typeof getServerTRPC>['caller']

/**
 * The draft's ready images, for the editor to draw what the body names. `null` when they cannot be
 * read (no storage, a fault): the editor then keeps every image as unknown, never drops one. A
 * failure here never refuses the page: the words open without their pictures.
 */
function readImages(caller: ServerCaller, draftId: string): () => Promise<LoadedImages | null> {
  // Asked for at once, beside `draft.get`; what it answers is read only for a draft, so a refusal
  // for a draft that turns out not to exist is never logged.
  const answer = Promise.resolve()
    .then(() => caller.asset.listForDraft({ draftId }))
    .then(
      (list) => ({ ok: true as const, list }),
      (error: unknown) => ({ ok: false as const, error }),
    )
  return async () => {
    const read = await answer
    if (read.ok) {
      return {
        images: read.list.images.map(({ id, url, width, height }) => ({ id, url, width, height })),
        complete: read.list.complete,
      }
    }
    if (errorReasonOf(read.error) !== 'storage-unavailable') {
      getLogger().error("A draft's images could not be read", read.error, { draftId })
    }
    return null
  }
}

async function readDraft(draftId: string): Promise<DraftRoute> {
  // The rule draft.get's input uses: a malformed id never reaches the API, so no zod message is
  // thrown in the render. An id has one spelling, upper case; another goes to it before any call.
  const spelling = draftId.toUpperCase()
  if (!ID.safeParse(spelling).success) return { kind: 'not-found' }
  if (spelling !== draftId) return { kind: 'respelled', draftId: spelling }

  const { caller } = getServerTRPC()
  // Nothing in the images' read needs the draft's answer but the id, which is here already.
  const images = readImages(caller, draftId)
  let result
  try {
    result = await caller.draft.get({ id: draftId })
  } catch (error) {
    const refusal = classifyRefusal(error)
    if (refusal === 'unauthorized') return { kind: 'signed-out' }
    if (refusal === 'not-found' && errorReasonOf(error) === 'draft-not-found') {
      return { kind: 'not-found' }
    }
    // Anything else is a fault: a fixed message, no cause. The procedure has logged it.
    throw new ServerCallError(error instanceof TRPCError ? error.code : 'UNKNOWN')
  }

  if (result.status === 'draft') {
    return { kind: 'draft', loaded: loadedFrom(result.draft, await images()) }
  }
  if (result.status === 'none') return { kind: 'new' }

  // Only the author reaches `published`, so the post's author is the session's user.
  const user = await getSessionUser()
  if (!user?.username) return { kind: 'not-found' }
  return { kind: 'published', path: Links.post({ username: user.username, ...result.post }) }
}

/**
 * What `/create/<draftId>` shows. Read once per request: the page, its metadata, and the app bar
 * and sidebar slots all call it, and React's `cache` runs `draft.get` once.
 */
export const readDraftRoute = cache(readDraft)

/**
 * The draft for a page or slot of `step` (`/create/<draftId>` or `/create/<draftId>/publish`), or
 * the route's interrupt: the 401 page, the 404 page, a redirect to the published post, or a
 * permanent redirect to the same step of the id's upper-case spelling. Every one of them calls it,
 * so no slot renders a draft the page refused.
 */
export async function enterDraftRoute(
  draftId: string,
  step: CreateRoute['step'],
): Promise<OpenDraftRoute> {
  const route = await readDraftRoute(draftId)
  switch (route.kind) {
    case 'signed-out':
      return unauthorized()
    case 'not-found':
      return notFound()
    case 'published':
      return redirect(route.path)
    case 'respelled': {
      const paths = createPaths(route.draftId)
      return permanentRedirect(step === 'publish' ? paths.publish : paths.edit)
    }
    default:
      return route
  }
}

/** The scope's `loaded` copy: the stored draft, or none for an id no one holds yet. */
export function loadedOf(route: OpenDraftRoute): LoadedDraft | undefined {
  return route.kind === 'draft' ? route.loaded : undefined
}

/** The editor's metadata, on `/create` and `/create/<id>`. */
export const createMetadata: Metadata = {
  title: 'Create — Huxtrix',
  description: 'Get creative: share a useful hack or trick',
}

/** The publish step's metadata, on `/create/publish` and `/create/<id>/publish`. */
export const publishMetadata: Metadata = {
  title: 'Publish — Huxtrix',
  description: 'Choose where your article appears',
}

/**
 * A draft page's metadata: `metadata`, or the error page's when the page is refused (its own
 * would otherwise win in the browser). Never the draft's title.
 */
export async function draftRouteMetadata(draftId: string, metadata: Metadata): Promise<Metadata> {
  const route = await readDraftRoute(draftId)
  if (route.kind === 'signed-out') return unauthorizedMetadata
  if (route.kind === 'not-found') return notFoundMetadata
  return metadata
}
