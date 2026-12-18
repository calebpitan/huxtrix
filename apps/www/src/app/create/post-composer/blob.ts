import { releasePreview } from '@/components/images/previews'

/** Releases a preview this tab made. An address from anywhere else is left alone. */
export function revokeBlob(url: string | null) {
  releasePreview(url)
}
