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
 * zlib's level for every PNG written. Level 9 is pathological on some valid uploads: a 50 MP
 * two-colour palette PNG took 53 s at level 9 and 2.9 s at level 6, on one CPU.
 */
export const PNG_COMPRESSION_LEVEL = 6

/**
 * How long one image may take to decode and re-encode. The worst case it can stop, a 100 MP
 * animated WebP, measured 8.75 s on one CPU here; on a Vercel vCPU, assumed 2 to 2.5 times
 * slower, about 22 s. The worst truecolour PNG at level 6 measured 2.6 s (about 7 s there).
 * Thirty seconds is above both and leaves 15 s of the 45 s confirm budget for storage and the
 * database. It bounds decoding, the truecolour PNG writer, and the WebP writer. It does not stop
 * mozjpeg's last pass, the GIF writer's, or the palette PNG writer's quantisation, which run after
 * libvips's last progress signal (docs/internal/uploads.md).
 */
export const IMAGE_TIMEOUT_SECONDS = 30

/** Uploads one author may create in `UPLOAD_COUNT_WINDOW_SECONDS`, refused ones included */
export const UPLOADS_PER_DAY = 200

/** The window `UPLOADS_PER_DAY` counts over: 24 hours */
export const UPLOAD_COUNT_WINDOW_SECONDS = 24 * 60 * 60

/** How long a signed upload URL works */
export const UPLOAD_URL_TTL_SECONDS = 300

/** How long after `createUpload` an upload can still be confirmed. Later, the cleanup removes it. */
export const CONFIRM_WINDOW_SECONDS = 60 * 60

/**
 * How long a confirm's claim on its row lasts. Longer than the route's `maxDuration` (60 s) with
 * room to spare, so no confirm outlives its claim; a claim runs out only after its confirm was
 * killed. The route's test in `apps/www` pins the margin.
 */
export const CONFIRM_LEASE_SECONDS = 120

/** Every storage call of one confirm ends by this deadline, under the route's `maxDuration`. */
export const CONFIRM_BUDGET_MS = 45_000

/** The age past which the cleanup removes a pending or refused asset, or a ready one no draft or post holds */
export const CLEANUP_AGE_SECONDS = 24 * 60 * 60

/** Rows the cleanup reads per query */
export const CLEANUP_BATCH = 100

/** Object deletes the cleanup has in flight at once */
export const CLEANUP_CONCURRENCY = 8

/** How long one cleanup run may work, under the cron route's `maxDuration` (60 s) */
export const CLEANUP_BUDGET_MS = 50_000

/** The most assets `asset.listForDraft` returns: a day's uploads */
export const LIST_FOR_DRAFT_LIMIT = UPLOADS_PER_DAY
