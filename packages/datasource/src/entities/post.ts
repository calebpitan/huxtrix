import z from 'zod'

import { PostType, Visibility } from '../schema/limits'
import { type PostDict, PostModel } from '../schema/post/model'
import { DeepReadonly } from '../type'
import { BaseEntity, ID } from './base'
import { BodyNodeVObject } from './draft'

export type PostEntity = DeepReadonly<z.infer<typeof PostEntity>>

/**
 * A published post as the server holds it. A reader may see the content fields, with the cover and
 * media as URLs and the author as a public user. `draftId` (it was the private draft URL),
 * `bodyText`, `rewardsEnabled` (until rewards ship), and `deletedAt` never leave the server.
 */
export const PostEntity = z.object({
  ...BaseEntity.shape,
  authorId: ID,
  draftId: ID,
  type: z.enum([PostType.post, PostType.article]),
  title: z.string(),
  subtitle: z.string(),
  body: z.array(BodyNodeVObject),
  bodyFormat: z.int().min(1),
  bodyText: z.string(),
  excerpt: z.string(),
  wordCount: z.int().min(0),
  slug: z.string().nullable(),
  spaceId: ID.nullable(),
  coverAssetId: ID.nullable(),
  media: z.array(ID),
  visibility: z.enum([Visibility.everyone, Visibility.space]),
  rewardsEnabled: z.boolean(),
  publishedAt: z.date(),
})

export const PostEntityMapper = {
  /**
   * A noop method that only helps to statically typecheck that a data matches an expected shape
   * @private
   */
  struct: (data: PostEntity): PostEntity => {
    return data
  },

  /** Map an entity from its corresponding model */
  from: (model: PostDict | PostModel): PostEntity => {
    return PostEntity.parse(
      PostEntityMapper.struct({
        id: model.id,
        authorId: model.authorId,
        draftId: model.draftId,
        type: model.type,
        title: model.title,
        subtitle: model.subtitle,
        body: model.body,
        bodyFormat: model.bodyFormat,
        bodyText: model.bodyText,
        excerpt: model.excerpt,
        wordCount: model.wordCount,
        slug: model.slug,
        spaceId: model.spaceId,
        coverAssetId: model.coverAssetId,
        media: model.media,
        visibility: model.visibility,
        rewardsEnabled: model.rewardsEnabled,
        publishedAt: model.publishedAt,
        createdAt: model.createdAt,
        updatedAt: model.updatedAt,
        deletedAt: model.deletedAt,
      }),
    )
  },

  /** Map an entity into its corresponding model */
  into: (entity: PostEntity): PostModel => {
    return new PostModel({ ...entity, body: [...entity.body], media: [...entity.media] })
  },

  /** Map a partial entity into the columns a write sets. Keys left undefined are not written. */
  pinto: (entity: Partial<PostEntity>): Partial<PostDict> => {
    const model = {
      title: entity.title,
      subtitle: entity.subtitle,
      body: entity.body && [...entity.body],
      bodyFormat: entity.bodyFormat,
      bodyText: entity.bodyText,
      excerpt: entity.excerpt,
      wordCount: entity.wordCount,
      slug: entity.slug,
      spaceId: entity.spaceId,
      coverAssetId: entity.coverAssetId,
      media: entity.media && [...entity.media],
      visibility: entity.visibility,
      rewardsEnabled: entity.rewardsEnabled,
      deletedAt: entity.deletedAt,
    }

    return Object.fromEntries(Object.entries(model).filter(([, v]) => typeof v !== 'undefined'))
  },
}
