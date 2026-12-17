import z from 'zod'

import { type DraftDict, DraftModel } from '../schema/draft/model'
import { PostType, Visibility } from '../schema/limits'
import { DeepReadonly } from '../type'
import { BaseEntity, ID } from './base'

export type DraftEntity = DeepReadonly<z.infer<typeof DraftEntity>>

/** One node of a body, kept as the editor wrote it. Plate is not a dependency of this package. */
export const BodyNodeVObject = z.record(z.string(), z.unknown())

/**
 * A draft as the server holds it. Every field may go to the draft's author, except `authorId`
 * (implied), `lastSaveId`, `postId`, and `deletedAt`, which never leave the server. Nobody else
 * sees a draft.
 */
export const DraftEntity = z.object({
  ...BaseEntity.shape,
  authorId: ID,
  type: z.enum([PostType.post, PostType.article]),
  title: z.string(),
  subtitle: z.string(),
  body: z.array(BodyNodeVObject),
  bodyFormat: z.int().min(1),
  spaceId: ID.nullable(),
  coverAssetId: ID.nullable(),
  tags: z.array(z.string()),
  media: z.array(ID),
  visibility: z.enum([Visibility.everyone, Visibility.space]),
  rewardsEnabled: z.boolean(),
  revision: z.int().min(1),
  lastSaveId: z.string().nullable(),
  postId: ID.nullable(),
})

export const DraftEntityMapper = {
  /**
   * A noop method that only helps to statically typecheck that a data matches an expected shape
   * @private
   */
  struct: (data: DraftEntity): DraftEntity => {
    return data
  },

  /** Map an entity from its corresponding model */
  from: (model: DraftDict | DraftModel): DraftEntity => {
    return DraftEntity.parse(
      DraftEntityMapper.struct({
        id: model.id,
        authorId: model.authorId,
        type: model.type,
        title: model.title,
        subtitle: model.subtitle,
        body: model.body,
        bodyFormat: model.bodyFormat,
        spaceId: model.spaceId,
        coverAssetId: model.coverAssetId,
        tags: model.tags,
        media: model.media,
        visibility: model.visibility,
        rewardsEnabled: model.rewardsEnabled,
        revision: model.revision,
        lastSaveId: model.lastSaveId,
        postId: model.postId,
        createdAt: model.createdAt,
        updatedAt: model.updatedAt,
        deletedAt: model.deletedAt,
      }),
    )
  },

  /** Map an entity into its corresponding model */
  into: (entity: DraftEntity): DraftModel => {
    return new DraftModel({
      ...entity,
      body: [...entity.body],
      tags: [...entity.tags],
      media: [...entity.media],
    })
  },

  /** Map a partial entity into the columns a write sets. Keys left undefined are not written. */
  pinto: (entity: Partial<DraftEntity>): Partial<DraftDict> => {
    const model = {
      type: entity.type,
      title: entity.title,
      subtitle: entity.subtitle,
      body: entity.body && [...entity.body],
      bodyFormat: entity.bodyFormat,
      spaceId: entity.spaceId,
      coverAssetId: entity.coverAssetId,
      tags: entity.tags && [...entity.tags],
      media: entity.media && [...entity.media],
      visibility: entity.visibility,
      rewardsEnabled: entity.rewardsEnabled,
    }

    return Object.fromEntries(Object.entries(model).filter(([, v]) => typeof v !== 'undefined'))
  },
}
