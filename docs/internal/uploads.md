# Image uploads

## Purpose

Authors add images to drafts. The browser uploads the file straight to a private bucket, and the
server then checks it, re-encodes it, and stores the result in a public bucket served from the image
host. What is stored is always an image the server wrote.

This file grows with the feature. It covers object storage (see also
[API layer](api.md#object-storage)) and the checks and re-encoding. The procedures, the cleanup, and
the configuration are added when they land.

## Implementation

### Files

| File                                                                                                   | Role                                                            |
| ------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------- |
| [`packages/trpc/src/services/storage/`](../../packages/trpc/src/services/storage/)                     | `Storage` and its R2 implementation, with timeouts and retries  |
| [`packages/trpc/src/services/image/process.ts`](../../packages/trpc/src/services/image/process.ts)     | `processImage`: the checks, then the re-encode                  |
| [`packages/trpc/src/services/image/limits.ts`](../../packages/trpc/src/services/image/limits.ts)       | Every limit, and the slot counts                                |
| [`packages/trpc/src/services/image/sniff.ts`](../../packages/trpc/src/services/image/sniff.ts)         | The type from the leading bytes, and whether a WebP is lossless |
| [`packages/trpc/src/services/image/icc.ts`](../../packages/trpc/src/services/image/icc.ts)             | Reads an ICC profile's description                              |
| [`packages/trpc/src/services/image/sharp.ts`](../../packages/trpc/src/services/image/sharp.ts)         | `loadSharp`: sharp with the loaders restricted                  |
| [`packages/trpc/src/services/image/slots.ts`](../../packages/trpc/src/services/image/slots.ts)         | How many images are re-encoded at once                          |
| [`packages/trpc/src/server/errors/asset/`](../../packages/trpc/src/server/errors/asset/)               | The refusals, each with its own reason and HTTP code            |
| [`packages/trpc/src/testing/images.ts`](../../packages/trpc/src/testing/images.ts), `icc.ts`, `png.ts` | Small test images, ICC profiles built in code, PNG tagging      |

### Checks

`processImage(bytes, declaredType)` refuses, in this order:

| Check                                                  | Error                         | Reason                      | Code                  |
| ------------------------------------------------------ | ----------------------------- | --------------------------- | --------------------- |
| More than 10 MiB                                       | `AssetTooLargeError`          | `asset-too-large`           | PAYLOAD_TOO_LARGE     |
| Leading bytes not JPEG, PNG, WebP, or GIF              | `AssetNotAnImageError`        | `asset-not-an-image`        | UNPROCESSABLE_CONTENT |
| Leading bytes another allowed type than declared       | `AssetTypeMismatchError`      | `asset-type-mismatch`       | UNPROCESSABLE_CONTENT |
| sharp cannot read the headers, or reads another format | `AssetNotAnImageError`        | `asset-not-an-image`        | UNPROCESSABLE_CONTENT |
| A side over 65,500 px                                  | `AssetTooWideOrTallError`     | `asset-too-wide-or-tall`    | UNPROCESSABLE_CONTENT |
| A frame over 50 MP                                     | `AssetTooManyPixelsError`     | `asset-too-many-pixels`     | UNPROCESSABLE_CONTENT |
| More than 300 frames                                   | `AssetTooManyFramesError`     | `asset-too-many-frames`     | UNPROCESSABLE_CONTENT |
| Over 100 MP in all frames                              | `AssetAnimationTooLargeError` | `asset-animation-too-large` | UNPROCESSABLE_CONTENT |
| The decode fails                                       | `AssetNotAnImageError`        | `asset-not-an-image`        | UNPROCESSABLE_CONTENT |
| Decoding and re-encoding run past 30 s                 | `AssetProcessingTimeoutError` | `asset-processing-timeout`  | UNPROCESSABLE_CONTENT |

- The limits are read from the headers (`metadata()`) before anything is decoded. sharp's
  `limitInputPixels` (100 MP) is a backstop on the decode.
- The mismatch message names both types: "This file is a WebP image, but it was added as a JPEG.
  Rename it to end in .webp and add it again." Built with no types (a refusal repeated from a stored
  row), it names none.
- `loadSharp()` blocks every libvips loader except JPEG, PNG, WebP, and GIF from a buffer, so an
  SVG, TIFF, HEIF, AVIF, or PDF is refused by libvips itself even past the leading-bytes check. It
  also turns off the operation cache and runs one thread per image. It does this on first use, not
  at import.

### Re-encoding

| Input                            | Pipeline                                                                    | Output           |
| -------------------------------- | --------------------------------------------------------------------------- | ---------------- |
| JPEG                             | upright → colour → `jpeg({ quality: 85, mozjpeg: true })`                   | `image/jpeg`     |
| PNG, palette                     | upright → colour → `png({ compressionLevel: 9, palette: true, dither: 0 })` | `image/png`      |
| PNG, truecolour                  | upright → colour → `png({ compressionLevel: 9 })`                           | `image/png`      |
| WebP, lossy                      | upright → colour → `webp({ quality: 85, effort: 4 })`                       | `image/webp`     |
| WebP, lossless                   | upright → colour → `webp({ lossless: true, effort: 4 })`                    | `image/webp`     |
| GIF or WebP, more than one frame | `animated: true` → colour → same encoder, frames, delays, and loop kept     | `animated: true` |

- The output has no EXIF, GPS, XMP, IPTC, or comments, and no bytes after the image. A still image
  is turned upright from its EXIF orientation; width and height are the upright size, and for an
  animation one frame's size.
- The stored type comes from the encoder's output, never from the upload.
- A WebP is lossless when every image in it (the still, or each frame) is a `VP8L` chunk. sharp's
  metadata does not say, so `isLosslessWebp` reads the RIFF chunks.

### Colour

- **Greyscale** stays one channel (two with alpha, as PNG). When it has a profile, its values are
  converted through it to sRGB's grey, and the profile is dropped. A test pins this: a stored 128
  under Gray Gamma 1.8 comes out at 146.5 ± 2.
- **No profile, or one whose description says sRGB:** plain sRGB with no profile.
- **Any other profile:** converted into Display P3 at 16 bits, and sharp's own 480-byte P3 profile
  is attached. Display P3 green stays exactly `(0,255,0)`. No text from the upload's profile reaches
  the output: a device profile can name the device.

### Slots

`imageSlots` lets `IMAGE_SLOTS` (1) re-encode run at once in a process. Up to `IMAGE_MAX_WAITING`
(4) more wait, each for at most `IMAGE_MAX_WAIT_MS` (15 s). A fifth waiter, or a wait that runs out,
gets `AssetBusyError` (`asset-busy`, CONFLICT), which the client retries.

What that gives: a usual 12 MP photo takes about 1 s, so four waiters clear well inside 15 s. A run
of worst-case images (about 9 s each here, more on Vercel) turns into `asset-busy` answers that the
client retries with backoff. That is the intended degradation.

### Measurements

Measured in a container with 1 CPU and 2 GB (the size of a Vercel Hobby function), sharp 0.35.6 and
libvips 8.18.8, on an Apple Silicon host, one process per case:

| Case (every input within the limits)             | Time       | Peak memory  | Output vs input       |
| ------------------------------------------------ | ---------- | ------------ | --------------------- |
| 50 MP photo-like JPEG, mozjpeg                   | 4.65 s     | 417 MB       | 0.62×                 |
| same, without mozjpeg                            | 0.81 s     | 385 MB       | 0.78×                 |
| 50 MP noise JPEG at q23, 9.6 MiB (worst JPEG)    | 9.00 s     | 530 MB       | 1.50×                 |
| same, Display P3 path                            | 9.51 s     | 528 MB       | 1.50×                 |
| same, without mozjpeg                            | 0.98 s     | 394 MB       | 1.60×                 |
| 50 MP palette PNG                                | 0.99 s     | 307 MB       | 1.00×                 |
| 50 MP 16-bit PNG, written at 8 bits              | 1.11 s     | 108 MB       | 0.52×                 |
| GIF, 100 MP in all frames                        | 6.0 s      | ≤ 181 MB     | 1.00×                 |
| WebP, 100 MP in all frames                       | 8.0–8.75 s | ≤ 541 MB     | 1.06–1.14×            |
| 12 MP JPEG saved at q60 / q75 / q92, mozjpeg q85 | about 1 s  | about 155 MB | 1.18× / 1.04× / 0.62× |

The 12 MP figures come from a synthetic image (blurred noise over a gradient), not a photograph. A
real photograph is part of the check against the real bucket.

## Decisions

- **Re-encode everything.** Re-encoding drops metadata, trailing bytes, and anything a decoder could
  be tricked by, and makes the stored type the server's own.
- **mozjpeg stays.** It costs 5 to 9 times the CPU of plain libjpeg for files about 20% smaller. It
  is the first thing to turn off if confirm time becomes a problem.
- **One slot.** Two of the worst accepted images at once take about 1.1 GB of the function's 2 GB,
  and there is one CPU.
- **Display P3 for any non-sRGB profile, not the upload's profile.** Keeping the profile leaks its
  text; an 8-bit conversion to P3 clips (P3 green became `(117,251,76)`); a list of known standard
  profiles can never be complete.
- **Greyscale stays one channel.** As RGB, a grey PNG grew 1.22× and a 16-bit grey one 1.06×; kept
  grey, 1.00× and 0.87×.
- **No second encode for a JPEG that grows.** See Limits.
- **Limits tested from headers.** The tests build headers that claim a large size, so no test
  decodes a large image.

## Limits

- **Processing stops after `IMAGE_TIMEOUT_SECONDS` (30 s)**, with sharp's `timeout()`, and the
  upload is refused with `asset-processing-timeout`. It covers decoding and the PNG and WebP
  writers. It does not stop mozjpeg's last pass or the GIF writer's: they run after libvips's last
  progress signal (a 25 MP noise JPEG finished after 6.1 s with a 1 s limit; a 25 MP noise image
  written as GIF stopped only after 16.9 s). For those only the pixel limits bound the time.
- **PNG at compression level 9 has a pathological case.** Two-level grey noise of 16 MP (a 9.85 MiB
  upload) takes 20.8 s to re-encode here, against 0.38 s at level 6; on Vercel that would pass the
  timeout and be refused.
- **The Vercel CPU is assumed 2 to 2.5 times slower** than the measurements above, so the worst
  accepted image takes about 20 to 24 s there. The confirm budget stays at 45 s. To be measured on a
  preview deployment.
- **16-bit input is written at 8 bits a channel.**
- **A low-quality JPEG can grow** when re-encoded at q85: 1.18× from q60, and 1.5× in the noise
  case. It is accepted, with no second encode. So the stored image can be larger than the 10 MiB
  upload limit, about 15 MiB at worst, and nothing may assume otherwise.
- **The sharp settings are process-wide.** Once an upload has been processed, anything else in the
  process using sharp has the same restricted loaders and one thread. On Vercel, image optimisation
  runs outside the function, so this does not reach `next/image`. Under `next dev` or `next start`,
  `next/image` could then no longer optimise AVIF or TIFF sources; the app's own images are JPEG.
- **HEIC and AVIF are refused.** Phones that save HEIC convert to JPEG when a file is picked in the
  browser on most platforms, but not all.
- **No content scanning.** An image is checked for being an image, not for what it shows.
