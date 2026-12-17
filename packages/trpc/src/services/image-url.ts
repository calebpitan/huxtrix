/**
 * The public address of a stored image, or `null` when images cannot be served. Image storage
 * (#75) is not on this branch yet, so every image is shown as missing. When #75 lands, the post
 * query's one call becomes `storage?.publicUrl(key) ?? null` and this file goes.
 */
export function assetPublicUrl(key: string): string | null {
  void key
  return null
}
