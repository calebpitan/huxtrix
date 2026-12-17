import z from 'zod'

import { type AssetDict, AssetModel } from '../schema/asset/model'
import { ASSET_CONTENT_TYPES, AssetStatus } from '../schema/limits'
import { DeepReadonly } from '../type'
import { BaseEntity, ID } from './base'

export type AssetEntity = DeepReadonly<z.infer<typeof AssetEntity>>

/**
 * An uploaded image as the server holds it. A client may see `id`, `width`, `height`,
 * `contentType`, `animated`, and a URL built from `key`. The raw `key`, `ownerId`, `draftId`,
 * `postId`, `byteSize`, `status`, `refusalReason`, and `confirmingUntil` never leave the server.
 */
export const AssetEntity = z.object({
  ...BaseEntity.shape,
  ownerId: ID,
  key: z.string().nullable(),
  contentType: z.enum(ASSET_CONTENT_TYPES),
  byteSize: z.int().positive(),
  width: z.int().positive().nullable(),
  height: z.int().positive().nullable(),
  animated: z.boolean(),
  status: z.enum([AssetStatus.pending, AssetStatus.ready, AssetStatus.refused]),
  refusalReason: z.string().nullable(),
  confirmingUntil: z.date().nullable(),
  draftId: ID.nullable(),
  postId: ID.nullable(),
})

export const AssetEntityMapper = {
  /**
   * A noop method that only helps to statically typecheck that a data matches an expected shape
   * @private
   */
  struct: (data: AssetEntity): AssetEntity => {
    return data
  },

  /** Map an entity from its corresponding model */
  from: (model: AssetDict | AssetModel): AssetEntity => {
    return AssetEntity.parse(
      AssetEntityMapper.struct({
        id: model.id,
        ownerId: model.ownerId,
        key: model.key,
        contentType: model.contentType,
        byteSize: model.byteSize,
        width: model.width,
        height: model.height,
        animated: model.animated,
        status: model.status,
        refusalReason: model.refusalReason,
        confirmingUntil: model.confirmingUntil,
        draftId: model.draftId,
        postId: model.postId,
        createdAt: model.createdAt,
        updatedAt: model.updatedAt,
        deletedAt: model.deletedAt,
      }),
    )
  },

  /** Map an entity into its corresponding model */
  into: (entity: AssetEntity): AssetModel => {
    return new AssetModel({ ...entity })
  },

  /** Map a partial entity into the columns a write sets. Keys left undefined are not written. */
  pinto: (entity: Partial<AssetEntity>): Partial<AssetDict> => {
    const model = {
      key: entity.key,
      contentType: entity.contentType,
      byteSize: entity.byteSize,
      width: entity.width,
      height: entity.height,
      animated: entity.animated,
      status: entity.status,
      refusalReason: entity.refusalReason,
      confirmingUntil: entity.confirmingUntil,
      draftId: entity.draftId,
      postId: entity.postId,
    }

    return Object.fromEntries(Object.entries(model).filter(([, v]) => typeof v !== 'undefined'))
  },
}
