import z from 'zod'

import { type TagDict, TagModel } from '../schema/tag/model'
import { DeepReadonly } from '../type'
import { BaseEntity } from './base'

export type TagEntity = DeepReadonly<z.infer<typeof TagEntity>>

export const TagEntity = z.object({
  ...BaseEntity.shape,
  slug: z.string(),
  name: z.string(),
})

export const TagEntityMapper = {
  /**
   * A noop method that only helps to statically typecheck that a data matches an expected shape
   * @private
   */
  struct: (data: TagEntity): TagEntity => {
    return data
  },

  /** Map an entity from its corresponding model */
  from: (model: TagDict | TagModel): TagEntity => {
    return TagEntity.parse(
      TagEntityMapper.struct({
        id: model.id,
        slug: model.slug,
        name: model.name,
        createdAt: model.createdAt,
        updatedAt: model.updatedAt,
        deletedAt: model.deletedAt,
      }),
    )
  },

  /** Map an entity into its corresponding model */
  into: (entity: TagEntity): TagModel => {
    return new TagModel({ ...entity })
  },

  /** Map a partial entity into the columns an update writes */
  pinto: (entity: Partial<TagEntity>): Partial<TagDict> => {
    const model = { slug: entity.slug, name: entity.name, deletedAt: entity.deletedAt }

    return Object.fromEntries(Object.entries(model).filter(([, v]) => typeof v !== 'undefined'))
  },
}
