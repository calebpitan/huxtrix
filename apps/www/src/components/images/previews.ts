/**
 * The one owner of `URL.createObjectURL` in the app. A preview is a `blob:` address for a file the
 * author picked, drawn until the uploaded image is ready. Each one holds the file in memory until it
 * is revoked, so every preview made here is released exactly once: on replace, on remove, when the
 * uploaded image has loaded, or when the session that made it is disposed.
 *
 * ESLint forbids `URL.createObjectURL` and `URL.revokeObjectURL` everywhere else (the rule is in
 * `apps/www/eslint.config.js`; `previews.test.tsx` also scans the folders ESLint skips).
 */

export interface Preview {
  /** The `blob:` address to draw */
  readonly url: string
  /** Revokes the address. Safe to call more than once; only the first call revokes. */
  release(): void
}

const live = new Map<string, Preview>()

/** A preview of `file`, live until `release()` */
export function createPreview(file: Blob): Preview {
  const url = URL.createObjectURL(file)
  let released = false
  const preview: Preview = {
    url,
    release() {
      if (released) return
      released = true
      live.delete(url)
      URL.revokeObjectURL(url)
    },
  }
  live.set(url, preview)
  return preview
}

/**
 * Releases the preview at `url`, for a caller that kept only the address. Does nothing for an
 * address this module did not make, or one already released.
 */
export function releasePreview(url: string | null | undefined): void {
  if (url) live.get(url)?.release()
}

/** How many previews are live: made and not yet released. For tests and the session's dispose. */
export function livePreviewCount(): number {
  return live.size
}
