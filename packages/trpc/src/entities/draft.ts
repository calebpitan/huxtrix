import {
  BodyNodeVObject,
  type DraftEntity,
  type DraftSummary,
  ID,
  type PostEntity,
  PostType,
  Visibility,
} from '@hux/datasource'

import z from 'zod'

const DraftType = z.enum([PostType.post, PostType.article])

export type DraftReadEntity = z.infer<typeof DraftReadEntity>

/**
 * Everything the draft API sends about a draft, to its author only. It is the output schema, so any
 * other key is stripped: never `authorId` (implied), `lastSaveId`, `postId` or `deletedAt`.
 */
export const DraftReadEntity = z.object({
  id: ID,
  type: DraftType,
  title: z.string(),
  subtitle: z.string(),
  body: z.array(BodyNodeVObject),
  bodyFormat: z.int().min(1),
  spaceId: ID.nullable(),
  coverAssetId: ID.nullable(),
  media: z.array(ID),
  tags: z.array(z.string()),
  visibility: z.enum([Visibility.everyone, Visibility.space]),
  rewardsEnabled: z.boolean(),
  revision: z.int().min(1),
  createdAt: z.date(),
  updatedAt: z.date(),
})

export type DraftListItemReadEntity = z.infer<typeof DraftListItemReadEntity>

/** One row of `draft.list`: no body, ever. A short post has no title and sends `''`. */
export const DraftListItemReadEntity = z.object({
  id: ID,
  type: DraftType,
  title: z.string(),
  updatedAt: z.date(),
})

/** Where a published draft went: enough for the editor to send its author to the post. */
export const PublishedDraftPostReadEntity = z.object({
  id: ID,
  type: DraftType,
  slug: z.string().nullable(),
})

export type DraftGetResult = z.infer<typeof DraftGetResult>

/**
 * What `draft.get` answers for an id:
 *
 * - `draft`: the caller's draft.
 * - `published`: the caller published a post from this id; the draft is gone.
 * - `none`: nobody holds the id. A first save on it creates the draft.
 *
 * An id someone else holds is `NOT_FOUND draft-not-found`, not a result.
 */
export const DraftGetResult = z.discriminatedUnion('status', [
  z.object({ status: z.literal('draft'), draft: DraftReadEntity }),
  z.object({ status: z.literal('published'), post: PublishedDraftPostReadEntity }),
  z.object({ status: z.literal('none') }),
])

export const DraftReadEntityMapper = {
  fromEntity: (draft: DraftEntity): DraftReadEntity => {
    return DraftReadEntity.parse({
      id: draft.id,
      type: draft.type,
      title: draft.title,
      subtitle: draft.subtitle,
      body: [...draft.body],
      bodyFormat: draft.bodyFormat,
      spaceId: draft.spaceId,
      coverAssetId: draft.coverAssetId,
      media: [...draft.media],
      tags: [...draft.tags],
      visibility: draft.visibility,
      rewardsEnabled: draft.rewardsEnabled,
      revision: draft.revision,
      createdAt: draft.createdAt,
      updatedAt: draft.updatedAt,
    } satisfies z.input<typeof DraftReadEntity>)
  },

  fromSummary: (summary: DraftSummary): DraftListItemReadEntity => {
    return DraftListItemReadEntity.parse({
      id: summary.id,
      type: summary.type,
      title: summary.title,
      updatedAt: summary.updatedAt,
    } satisfies z.input<typeof DraftListItemReadEntity>)
  },

  fromPost: (post: PostEntity): z.infer<typeof PublishedDraftPostReadEntity> => {
    return PublishedDraftPostReadEntity.parse({ id: post.id, type: post.type, slug: post.slug })
  },
}
