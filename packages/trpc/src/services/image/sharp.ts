import sharp from 'sharp'

let configured = false

/**
 * sharp, set up for uploads on first use rather than at import, so importing the package changes
 * nothing. libvips keeps these settings for the whole process, so from then on they also apply to
 * anything else in the process that uses sharp.
 *
 * - Only the JPEG, PNG, WebP, and GIF loaders, from a buffer, may run. Every other loader (SVG,
 *   TIFF, HEIF, AVIF, PDF, and the file loaders) is blocked in libvips itself, behind the check of
 *   the leading bytes. The GIF loader is `Nsgif` in libvips 8.18.
 * - No operation cache: each upload is decoded once.
 * - One thread per image. The function has one CPU, and `IMAGE_SLOTS` decides how many images run
 *   at once.
 */
export function loadSharp(): typeof sharp {
  if (!configured) {
    sharp.block({ operation: ['VipsForeignLoad'] })
    sharp.unblock({
      operation: [
        'VipsForeignLoadJpegBuffer',
        'VipsForeignLoadPngBuffer',
        'VipsForeignLoadWebpBuffer',
        'VipsForeignLoadNsgifBuffer',
      ],
    })
    sharp.cache(false)
    sharp.concurrency(1)
    configured = true
  }
  return sharp
}
