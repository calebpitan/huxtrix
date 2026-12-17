import { ASSET_CONTENT_TYPES, type AssetEntity, ID } from '@hux/datasource'

import z from 'zod'

export type AssetReadEntity = z.infer<typeof AssetReadEntity>

/**
 * Everything `asset.confirm` and `asset.listForDraft` send about an image. It is their output
 * schema, so any other key is stripped. The object key, the owner, the draft, and the claim never
 * leave the server; `url` is the image host's.
 */
export const AssetReadEntity = z.object({
  id: ID,
  url: z.url(),
  contentType: z.enum(ASSET_CONTENT_TYPES),
  byteSize: z.int().positive(),
  width: z.int().positive(),
  height: z.int().positive(),
  animated: z.boolean(),
})

export const AssetReadEntityMapper = {
  /** A ready asset, with `url` from `publicUrl(key)`. Throws for one that is not ready. */
  fromReady: (asset: AssetEntity, publicUrl: (key: string) => string): AssetReadEntity => {
    if (asset.status !== 'ready' || !asset.key || !asset.width || !asset.height) {
      throw new Error('AssetReadEntityMapper.fromReady: the asset is not ready')
    }

    return AssetReadEntity.parse({
      id: asset.id,
      url: publicUrl(asset.key),
      contentType: asset.contentType,
      byteSize: asset.byteSize,
      width: asset.width,
      height: asset.height,
      animated: asset.animated,
    } satisfies z.input<typeof AssetReadEntity>)
  },
}
