import z from 'zod'

import { type SpaceDict, SpaceModel } from '../schema/space/model'
import { DeepReadonly } from '../type'
import { BaseEntity } from './base'

export type SpaceEntity = DeepReadonly<z.infer<typeof SpaceEntity>>

export const SpaceEntity = z.object({
  ...BaseEntity.shape,
  slug: z.string(),
  name: z.string(),
  description: z.string(),
})

export const SpaceEntityMapper = {
  /**
   * A noop method that only helps to statically typecheck that a data matches an expected shape
   * @private
   */
  struct: (data: SpaceEntity): SpaceEntity => {
    return data
  },

  /** Map an entity from its corresponding model */
  from: (model: SpaceDict | SpaceModel): SpaceEntity => {
    return SpaceEntity.parse(
      SpaceEntityMapper.struct({
        id: model.id,
        slug: model.slug,
        name: model.name,
        description: model.description,
        createdAt: model.createdAt,
        updatedAt: model.updatedAt,
        deletedAt: model.deletedAt,
      }),
    )
  },

  /** Map an entity into its corresponding model */
  into: (entity: SpaceEntity): SpaceModel => {
    return new SpaceModel({ ...entity })
  },

  /** Map a partial entity into the columns an update writes */
  pinto: (entity: Partial<SpaceEntity>): Partial<SpaceDict> => {
    const model = {
      slug: entity.slug,
      name: entity.name,
      description: entity.description,
      deletedAt: entity.deletedAt,
    }

    return Object.fromEntries(Object.entries(model).filter(([, v]) => typeof v !== 'undefined'))
  },
}
