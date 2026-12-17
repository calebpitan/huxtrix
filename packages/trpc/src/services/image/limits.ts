/**
 * What an image upload may be, and how many are processed at once. Measured on one CPU with 2 GB,
 * the size of a Vercel Hobby function; see docs/internal/uploads.md for the figures.
 */

/** 10 MiB, the most an upload may declare and the most a confirm reads. */
export const MAX_UPLOAD_BYTES = 10 * 1024 * 1024

/** Pixels in one frame. A still image is one frame. */
export const MAX_FRAME_PIXELS = 50_000_000

/** Pixels in all frames of an animation together. Also sharp's `limitInputPixels`, as a backstop. */
export const MAX_TOTAL_PIXELS = 100_000_000

/** Frames in an animation */
export const MAX_FRAMES = 300

/** The longest side, JPEG's own maximum. The pixel limits bound memory; this one stops an output the encoder would refuse. */
export const MAX_SIDE = 65_500

/**
 * Re-encodes at once in one process. Two of the worst accepted images at once take about 1.1 GB
 * of the function's 2 GB, so one.
 */
export const IMAGE_SLOTS = 1

/** Confirms that may wait for a slot. One more answers `asset-busy` at once. */
export const IMAGE_MAX_WAITING = 4

/** How long a confirm waits for a slot before it answers `asset-busy` */
export const IMAGE_MAX_WAIT_MS = 15_000

/**
 * How long one image may take to decode and re-encode. The worst accepted image measured about
 * 9.5 s on one CPU here; on a Vercel vCPU, assumed 2 to 2.5 times slower, about 24 s. Thirty
 * seconds is above that and leaves 15 s of the 45 s confirm budget for storage and the database.
 * It bounds decoding and the PNG and WebP writers. It does not stop mozjpeg's last pass or the
 * GIF writer's, which run after libvips's last progress signal (docs/internal/uploads.md).
 */
export const IMAGE_TIMEOUT_SECONDS = 30
