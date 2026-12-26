# Image uploads

## Purpose

Authors add images to drafts. The browser uploads the file straight to a private bucket, and the
server then checks it, re-encodes it, and stores the result in a public bucket served from the image
host. What is stored is always an image the server wrote.

This file covers object storage (see also [API layer](api.md#object-storage)), the three procedures,
the checks and re-encoding, the cleanup, and the configuration.

## Implementation

### Files

| File                                                                                                         | Role                                                                           |
| ------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------ |
| [`packages/trpc/src/services/storage/`](../../packages/trpc/src/services/storage/)                           | `Storage` and its R2 implementation, with timeouts and retries                 |
| [`packages/trpc/src/services/image/process.ts`](../../packages/trpc/src/services/image/process.ts)           | `processImage`: the checks, then the re-encode                                 |
| [`packages/content/src/images.ts`](../../packages/content/src/images.ts)                                     | The types, the leading-bytes sniff, the limits an author meets, and their text |
| [`packages/trpc/src/services/image/limits.ts`](../../packages/trpc/src/services/image/limits.ts)             | The server's limits and slot counts; re-exports the shared ones                |
| [`packages/trpc/src/services/image/sniff.ts`](../../packages/trpc/src/services/image/sniff.ts)               | Re-exports the shared sniff; whether a WebP is lossless                        |
| [`packages/trpc/src/services/image/icc.ts`](../../packages/trpc/src/services/image/icc.ts)                   | Reads an ICC profile's description                                             |
| [`packages/trpc/src/services/image/sharp.ts`](../../packages/trpc/src/services/image/sharp.ts)               | `loadSharp`: sharp with the loaders restricted                                 |
| [`packages/trpc/src/services/image/slots.ts`](../../packages/trpc/src/services/image/slots.ts)               | How many images are re-encoded at once                                         |
| [`packages/trpc/src/server/errors/asset/`](../../packages/trpc/src/server/errors/asset/)                     | The refusals, each with its own reason and HTTP code                           |
| [`packages/trpc/src/usecases/asset/`](../../packages/trpc/src/usecases/asset/)                               | `createUpload`, `confirm` (steps C0 to C9), `listForDraft`                     |
| [`packages/trpc/src/server/routers/asset/router.ts`](../../packages/trpc/src/server/routers/asset/router.ts) | The `asset` router                                                             |
| [`packages/datasource/src/repositories/asset.ts`](../../packages/datasource/src/repositories/asset.ts)       | Every statement, each one conditional                                          |
| [`packages/trpc/src/testing/images.ts`](../../packages/trpc/src/testing/images.ts), `icc.ts`, `png.ts`       | Small test images, ICC profiles built in code, PNG tagging                     |

The types, the sniff and the limits an author can meet (size, side, pixels, frames, uploads a day)
are defined once in `@hux/content`, which imports nothing, so the browser checks a file against the
values the server applies. The refusals name each limit through `IMAGE_LIMIT_TEXT`, built from the
same constants; `images.test.ts` pins that text, and `limits.test.ts` in trpc checks that the server
reads the shared values and that every refusal names them. `sniffImageType` reads at most
`SNIFF_BYTES` (12) leading bytes.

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
| PNG, palette                     | upright → colour → `png({ compressionLevel: 6, palette: true, dither: 0 })` | `image/png`      |
| PNG, truecolour                  | upright → colour → `png({ compressionLevel: 6 })`                           | `image/png`      |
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

### The calls

```mermaid
sequenceDiagram
  participant B as Browser
  participant S as Server
  participant U as Uploads bucket
  participant I as Images bucket
  B->>S: asset.createUpload({ draftId, contentType, byteSize })
  S-->>B: { id, uploadUrl, headers, expiresAt, expiresInSeconds }
  B->>U: PUT u/<id> (signed: type, size, 5 minutes)
  B->>S: asset.confirm({ id }), on its own
  S->>U: HEAD, then GET u/<id>
  S->>S: check and re-encode
  S->>I: PUT i/<token>.<ext>
  S->>U: DELETE u/<id>
  S-->>B: { id, url, contentType, byteSize, width, height, animated }
```

**`asset.createUpload({ draftId, contentType, byteSize })`**, a protected mutation in its own
transaction. Every statement is quick and nothing goes over the network.

1. A type other than JPEG, PNG, WebP, or GIF is refused (`asset-type-not-allowed`), and so is a size
   over 10 MiB (`asset-too-large`), before any query. With no storage configured, the answer is
   `storage-unavailable`.
2. The draft row is read `FOR KEY SHARE` with the author. No row is `draft-not-found`, the same for
   another author's draft. The lock means a delete of the draft cannot fall between this check and
   the insert: a delete that came first makes this call wait and then find no draft; a delete that
   comes after waits for the insert, and then sets the asset's `draft_id` to null. The draft row
   must exist before `createUpload`: #76 saves a new draft first.
3. `pg_advisory_xact_lock` on the author, then a count of their assets of the last 24 hours, refused
   ones included. At `UPLOADS_PER_DAY` (200) the answer is `upload-limit-reached`. The lock makes
   one author's calls run one at a time, so the count is exact; other authors never wait.
4. A pending row with no key, then a PUT signed for `u/<id>` that binds the content type, the byte
   size, and an expiry of `UPLOAD_URL_TTL_SECONDS` (300). The answer gives the expiry twice:
   `expiresAt`, a time on the server's clock, and `expiresInSeconds`, the lifetime (added by #76). A
   browser uses the lifetime and counts it on its own clock from when it sent the call, because its
   clock and the server's can disagree by minutes.

**`asset.confirm({ id })`**, a protected mutation with `meta({ transaction: 'none' })`: each
statement commits on its own, and every write is conditional, so a retry, two confirms at once, and
the cleanup are safe together. A call in a batch of more than one is refused with
`asset-confirm-batched`. One deadline, `CONFIRM_BUDGET_MS` (45 s), bounds every storage call.

| Step | What                                                                                                                                                                                                           |
| ---- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| C0   | Wait for an image slot (see Slots). Busy: `asset-busy`, nothing changed.                                                                                                                                       |
| C1   | Claim the row: the author's, pending, under an hour old, with no live claim. The claim lasts `CONFIRM_LEASE_SECONDS` (120), longer than the route's `maxDuration` (60).                                        |
| C1b  | Nothing claimed: ready answers the stored asset; refused repeats the stored reason; a live claim is `asset-busy`; over an hour old is `asset-upload-expired`; else `asset-not-found`.                          |
| C2   | `HEAD u/<id>`. Missing: `asset-upload-missing`, the row stays pending. Larger than declared or than 10 MiB: refuse (C4r).                                                                                      |
| C3   | `GET u/<id>`, capped at 10 MiB. Over: refuse (C4r).                                                                                                                                                            |
| C4   | `processImage`: the checks. A refusal goes to C4r.                                                                                                                                                             |
| C4r  | The row becomes `refused` with the reason, `u/<id>` is deleted (best effort), and the refusal is sent. If the update fails, the refusal is sent all the same and the upload is kept, so a retry refuses again. |
| C5   | Re-encode.                                                                                                                                                                                                     |
| C6a  | Record `i/<token>.<ext>` on the row before writing, keeping a key an earlier attempt recorded, so a retry writes the same object. Row no longer pending: C7b.                                                  |
| C6   | `PUT i/<key>` with the output's type and `Cache-Control: public, max-age=31536000, immutable`.                                                                                                                 |
| C7   | Mark the row ready with the output's type, size, width, height, and `animated`.                                                                                                                                |
| C7b  | Nothing marked: if another confirm made the row ready, answer with it and delete nothing; if the row is gone (the cleanup), delete `i/<key>` and answer `asset-not-found`.                                     |
| C8   | `DELETE u/<id>`, best effort. The uploads bucket's lifecycle rule backs it up.                                                                                                                                 |
| C9   | One log line (below), then the public asset.                                                                                                                                                                   |

Every exit that leaves the row pending releases the claim, matched on the claim's own time, so a
late release never clears a later confirm's claim. A confirm that is killed leaves a claim that
expires after 120 s.

What each failure leaves, and what clears it:

| Where it stops                          | What is left                                      | What clears it                                   |
| --------------------------------------- | ------------------------------------------------- | ------------------------------------------------ |
| The browser never uploads               | pending row, no object                            | the cleanup, after 24 h                          |
| C2 object missing                       | pending row, claim released                       | the client uploads again and retries; or cleanup |
| A refusal                               | `refused` row, upload deleted                     | a retry repeats the refusal; cleanup after 24 h  |
| A storage or database error in C2 to C7 | pending row, claim released, maybe a key recorded | the retry, which reuses the key                  |
| Killed after C6, before C7              | pending row with a key, and its images object     | the retry; otherwise the cleanup deletes both    |
| Killed after C7, before C8              | ready row, and a private `u/` object              | the lifecycle rule                               |

**`asset.listForDraft({ draftId })`**, a protected query: `{ images, complete }`. `images` are the
author's ready images of the draft, oldest first, at most `LIST_FOR_DRAFT_LIMIT` (200), in the same
shape `confirm` answers. The query asks the database for one more row than the limit: `complete` is
`true` when that row is absent, and `false` when the list was cut, so a client never takes an id
past the limit for a deleted image. Another author's draft and a draft with no row give the same
empty, complete list. (`complete` was added by #76.)

**What a client sees.** `confirm` and each image of `listForDraft` carry
`{ id, url, contentType, byteSize, width, height, animated }`, with `url` on the image host. The
object key, the owner, the draft, and the refusal never leave the server.

| Error                      | Reason                   | Code                | Message                                                                |
| -------------------------- | ------------------------ | ------------------- | ---------------------------------------------------------------------- |
| `AssetTypeNotAllowedError` | `asset-type-not-allowed` | BAD_REQUEST         | "This file type isn't supported. Use a JPEG, PNG, WebP, or GIF image." |
| `AssetUploadMissingError`  | `asset-upload-missing`   | PRECONDITION_FAILED | "The upload hasn't finished. Try again."                               |
| `AssetUploadExpiredError`  | `asset-upload-expired`   | PRECONDITION_FAILED | "This upload expired. Add the image again."                            |
| `AssetConfirmBatchedError` | `asset-confirm-batched`  | BAD_REQUEST         | "asset.confirm must be sent on its own, not in a batch."               |
| `AssetNotFoundError`       | `asset-not-found`        | NOT_FOUND           | "Image not found."                                                     |
| `DraftNotFoundError`       | `draft-not-found`        | NOT_FOUND           | "Draft not found."                                                     |
| `UploadLimitReachedError`  | `upload-limit-reached`   | TOO_MANY_REQUESTS   | "You've reached today's upload limit. Try again tomorrow."             |
| `StorageUnavailableError`  | `storage-unavailable`    | SERVICE_UNAVAILABLE | "Image uploads aren't available right now."                            |

The refusals of the checks are listed under Checks. A storage or database failure is a server fault.

**The confirm line.** Every confirm writes one info line, `asset confirm`, with `outcome` (`ready`,
`already-ready`, `refused`, `refused-again`, `busy`, `missing`, `expired`, `not-found`,
`unavailable`, or `fault`) and `durationMs`, and when known: `reason`; `inputBytes`, `outputBytes`,
`pixels`, `frames`, `format`; for `asset-not-an-image`, `check` (`sniff`, `header`, `format`, or
`decode`) and `operation`, the libvips operation its message starts with (`pngload_buffer`,
`VipsJpeg`); `storage`, the `{ operation, kind, status, code }` of the storage call that failed it;
and `uploadDelete`, the same for a failed delete of the upload. It holds only values written by
code: never an id, a key, a URL, a message, or an error object. A test spies on every log level
across a confirm and a refusal and finds none of them.

**Sending `asset.confirm`.** Send it unbatched, a few at a time (at most 3 in flight), and retry
`asset-busy` with backoff; the editor's upload client does (below). In a batch, one slow confirm
would hold every answer of the batch, and a timeout would lose them all; the server refuses a
batched confirm, so the mistake shows in development. #76 owns the client.

### The editor's uploads

**Previews.** A picked file is drawn from a `blob:` address until its upload is ready. Each one
holds the file in memory until it is revoked, so one module makes and revokes them all:
[`apps/www/src/components/images/previews.ts`](../../apps/www/src/components/images/previews.ts).
`createPreview(file)` answers `{ url, release() }`; `release` revokes once however often it is
called, and `releasePreview(url)` does the same for a caller that kept only the address, leaving any
address the module did not make alone. ESLint's `no-restricted-properties` forbids
`URL.createObjectURL` and `URL.revokeObjectURL` everywhere else in `apps/www/src`, and
`previews.test.tsx` scans every folder, the ones ESLint skips (`components/editor`, `components/ui`)
included. The tests count both calls and expect as many revokes as previews.

**The upload machine.** Plain TypeScript in
[`apps/www/src/lib/uploads/session.ts`](../../apps/www/src/lib/uploads/session.ts), with no React
and no editor: `createUploadSession({ transport, draft, network, queue, onReady })` answers
`add(file)` (a per-load `uploadId`), `state(id)`, `retry(id)`, `cancel(id)`, `imageLoaded(id)`,
`subscribe`, and `dispose()`, which another module can call when the session ends (#74 needs it).
Every outside thing is injected (the three calls, the draft, the network, the clock), so the tests
drive it with fake timers.

An image goes through `checking`, `waiting-for-draft`, `queued`, `uploading` (with `progress`),
`processing`, then `ready` (`assetId`, `src`, `width`, `height`), `failed` (`reason`, `message`,
`retryable`), or `canceled`. `uploadActions(state)` gives its buttons: Remove always; Retry for a
retryable failure, a canceled upload (an undo brings the node back canceled, and Retry starts it
again), and the draft stops that the table below marks.

`cancel(uploadId)` is called when nothing shows the upload any more. One in flight, waiting, or
failed with a Retry stops, frees its slot, and becomes `canceled`. A ready one keeps its asset and a
failure that cannot be retried stays that failure, so a refused file that comes back by undo or
paste shows why it was refused, with Remove and no Retry, and never asks the server again. Both
release their preview.

A preview the browser cannot draw (a refused file that is not an image) is hidden, not shown as the
browser's broken-image mark: `ImageGridCell` and `LandscapeImage` drop the `img` whose address
failed to load and keep the cell, its status and its text. Another address is drawn again.

- **Checks first.** The size against `MAX_UPLOAD_BYTES` and the type from the first `SNIFF_BYTES`,
  both from `@hux/content`. The sniffed type is what `createUpload` declares. Nothing is sent for a
  file that fails them.
- **The draft first.** An upload waits for the draft's id (`DraftGate`, from #71's save queue) and
  holds no slot while it waits.
- **Three at once in a tab.** `tabUploadQueue()` in
  [`queue.ts`](../../apps/www/src/lib/uploads/queue.ts), first come first served, shared by every
  session. A slot is held from `createUpload` to the confirm's answer, and given back on cancel and
  on `dispose()`.
- **A budget of 3 `createUpload` calls per automatic run.** Retries after a failure (1 s, then 3 s),
  new addresses after a refused PUT (403), and addresses that answer with under 15 s left all count;
  past 3 the image fails with `network`. A refusal is not retried. A Retry by hand starts a new run
  with a new budget, and reuses the open upload while its address has 15 s left: it sends the bytes
  again, or only confirms again if they arrived.
- **One clock.** An address ends, by the session's clock, at the moment `createUpload` was sent plus
  `expiresInSeconds`. The server's `expiresAt` is never compared with the browser's clock: a browser
  5 minutes ahead would find every address dead, one behind would trust a dead one. Tests run the
  session 10 minutes ahead and behind.
- **PUT.** At most 3 per run (1 s, then 3 s apart). A 403 opens a new address; another 4xx fails.
  The address is checked again after each wait, so no PUT starts with under 15 s left.
- **Confirm.** Each call has 70 s; `createUpload` 15 s. `asset-busy` and failures on the way are
  asked again after 2, 4, 8, 16, then every 30 s, each moved by up to 20% either way, for 180 s of
  online time; then `confirm-timeout`. `asset-upload-missing` sends the bytes again. A refusal of
  the image ends the run. What Retry does after each answer is one table, `CONFIRM_RETRY`:

  | Answer                                                                                                                                                                  | Then                                        |
  | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------- |
  | `asset-busy`, `asset-upload-missing`                                                                                                                                    | handled by the run itself                   |
  | `asset-not-an-image`, `asset-type-mismatch`, `asset-too-large`, `asset-too-many-pixels`, `asset-too-wide-or-tall`, `asset-too-many-frames`, `asset-animation-too-large` | no Retry: the same bytes fail again         |
  | `asset-processing-timeout`, `asset-upload-expired`, `asset-not-found`, any reason the session does not know                                                             | Retry opens a new upload (one of the day's) |
  | `storage-unavailable`, signed out (401), the window over (`confirm-timeout`)                                                                                            | Retry confirms the same upload              |

  `asset-processing-timeout` is stored on the row as its refusal, so confirming the same id again
  can only repeat it; Retry sends the bytes as a new upload. That costs the author one of the day's
  `UPLOADS_PER_DAY` (200) uploads, the same as any Retry that opens a new upload; at the limit,
  Retry answers `upload-limit-reached`. It stays retryable because a timeout can pass on a second
  try (another instance, a less busy one). A reason is looked up as an own key, so a reason like
  `constructor` off the wire is `server`.

- **Offline.** No call and no wait runs while the browser is offline; a wait resumes where it
  stopped, and time offline does not count toward the confirm's 180 s. A clock that jumps is checked
  at the next step: a PUT is never started on an address with under 15 s left, and a confirm that is
  due is still sent once before the window is called over.
- **Ready.** `onReady` is called once, so the session's owner marks the body changed. It runs after
  the image is ready: if it throws, the error goes to the logger and the image stays ready. The
  record drops its file and its signed address, which are never used again. The preview stays until
  `imageLoaded(id)`, which revokes it.
- **The secret.** The signed address stays in the session's own variables. No state, message, or
  error holds it; the tests serialize every state of a good run, a refused PUT, and a refused
  confirm and look for it.

What a failed image says ([`outcomes.ts`](../../apps/www/src/lib/uploads/outcomes.ts),
`FAILURE_OUTCOMES`). The limits are named through `IMAGE_LIMIT_TEXT`; a test fails when a message
types a number of its own.

| Reason                                                                                                   | Retry |
| -------------------------------------------------------------------------------------------------------- | ----- |
| `not-an-image`, `too-large` (the browser's checks)                                                       | no    |
| `asset-not-an-image`, `asset-type-mismatch`, `asset-too-large`, `asset-too-many-pixels`                  | no    |
| `asset-too-wide-or-tall`, `asset-too-many-frames`, `asset-animation-too-large`, `asset-type-not-allowed` | no    |
| `draft-not-found`                                                                                        | no    |
| `asset-upload-expired`, `asset-not-found`, `asset-processing-timeout`, `storage-unavailable`             | yes   |
| `upload-limit-reached`, `signed-out` (a 401)                                                             | yes   |
| `network`, `confirm-timeout`, `server` (anything else)                                                   | yes   |

What an image waiting for its draft says (`WAIT_OUTCOMES`). Remove is always offered; Retry asks for
the first save again. The image goes on by itself as soon as the draft has an id.

| The draft             | The image says                                                         | Retry |
| --------------------- | ---------------------------------------------------------------------- | ----- |
| saving                | Saving the draft first…                                                | no    |
| retrying the save     | Couldn't save the draft yet. Trying again…                             | no    |
| offline               | You're offline. The image uploads when you're back.                    | no    |
| `draft-limit-reached` | You have too many drafts. Delete one, then retry to upload this image. | yes   |
| `signed-out`          | Sign in again to upload this image.                                    | yes   |
| `draft-too-large`     | The draft is too large to save. Shorten it and the image uploads.      | no    |
| `draft-body-invalid`  | The draft can't be saved, so this image can't upload.                  | no    |
| any other stop        | The draft couldn't be saved. Retry to upload this image.               | yes   |

**The session's images.** [`images.ts`](../../apps/www/src/lib/uploads/images.ts),
`createSessionImages`, is the one resolver of an editor session. A body node, a gallery tile, or the
cover names its image by an `ImageRef` that never changes: `{ assetId }` for an image it came with
from the server, `{ uploadId }` for a file added in this tab. No reference carries a URL, and
nothing is ever written into a document when an upload finishes.

`resolve(ref)` answers what to draw:

| Phase     | When                                                                     | Drawn as                                          |
| --------- | ------------------------------------------------------------------------ | ------------------------------------------------- |
| `upload`  | an `uploadId` of this session                                            | its upload state (progress, failed, ready …)      |
| `stored`  | an `assetId` in the page's listing, or confirmed in this session         | its image                                         |
| `missing` | an `assetId` not in a listing the server said was complete               | "This image is no longer available.", with Remove |
| `unknown` | an `assetId` not in a cut listing, or with no listing at all             | "can't be shown right now", no Remove, kept saved |
| `foreign` | an `uploadId` this session never made: another tab, an earlier page load | nothing: dropped                                  |

`savedRef(ref)` answers what the session would save for a reference: `{ assetId }` for a stored or
unknown image and for an upload once it is ready, nothing for the rest. A save asks it only for an
upload ([`saved-images.ts`](../../apps/www/src/compositions/editor/saved-images.ts)): a stored
`{ assetId }` in the cover, the gallery or a body node is written as it is, a `missing` one too. A
listing can be older than the draft (a picture added on another device after this page read its
listing), and then the page draws a picture the server holds as missing: leaving it out would lose
it, while its save goes through. An id the server does not hold as this draft's ready image is
refused with `draft-image-not-usable` when it is the cover or in the gallery, and saving stops until
the cover or the gallery changes: removing the picture resumes it. In the body it is stored, since a
save does not check the body's images, and publish refuses it as `image-not-usable`. The page draws
a `missing` image as "This image is no longer available.", with Remove (`draft-store.images.test.ts`
"a stored image the listing lacks", `saved-images.test.ts`). `dropsOnPaste(ref)` is true for a
foreign upload and a missing image. When an upload becomes ready, `onReady(uploadId)` is called:
what a save writes changed though no reference did, and the session marks the field that shows the
upload (the cover, the gallery, the body) changed. The page's listing can be replaced with
`setListing`. `version()` changes whenever anything `resolve` answers may have, so React reads it
with `useSyncExternalStore`. `dispose()` stops every upload of the session.

**The images come with the draft.** `/create/<id>` reads a stored draft with `draft.get`, then calls
`asset.listForDraft` in process for the same request, and hands `{ id, url, width, height }` of each
image and `complete` to the editor as `LoadedDraft.images` (the listing the session's images take).
When the list cannot be read (no storage, or a fault, which is logged; `storage-unavailable` is not)
`images` is `null`, and the page still opens: the words come without their pictures, and every
stored image is `unknown`, so a save keeps it. A new id (`{ kind: 'new' }`) has no listing to read.

**The draft gate.** An upload waits for its draft at a `DraftGate`.
[`draft-gate.ts`](../../apps/www/src/lib/uploads/draft-gate.ts) builds one over #71's draft session
(`draftGateOf`): the id from `getSnapshot().draftId`, the wait from the save phase (`WAIT_BY_PHASE`)
and the stop reason (`STOP_BY_REASON`), and `ensureStored` from the session's, whose
`DraftNotStoredError` shows as its stop until the author retries. Both tables are typed over every
phase and reason, the server's draft reasons included, so a new one fails the type check. #71's
types are copied there from its branch until it lands; then they become imports.
`storedDraftGate(id)` is the gate for a draft the server already holds. The editor's sessions use
`draftGateOf(session)`
([`session-images.ts`](../../apps/www/src/compositions/editor/session-images.ts)): the gate has an
id only once the server answered a save (revision 1 or more). An image added to a new draft asks for
the first save (`ensureStored`), shows "Saving the draft first…" (or the retry, offline or stop
line) and starts by itself once the draft has its id, with no Retry. Retry is offered only on a
stop, and asks for the save again.

**Sessions and the layout.** Each `DraftSession` owns its images (`session.images`), built the first
time a scope of the draft renders, by the factory the `TextEditorProvider` gives its `DraftStore`
(`sessionImagesFactory`, from the upload client, the browser's online flag, and the tab's queue; a
test passes `uploads`). The scope provides them to its subtree as the `ImageSessionContext`
([`image-session.ts`](../../apps/www/src/components/images/image-session.ts)), with `canAdd`, false
while the draft's body could not be opened: then no control adds an image. A ready upload marks the
field that shows it changed, so the next save writes its asset. When the create layout unmounts,
`DraftStore.dispose()` ends every session's uploads. When a draft is dropped (`PausedDraft.drop()`,
for delete and publish alike) the store ends its sessions' uploads itself: each in-flight request is
aborted, previews are released, and nothing of the draft saves again.

**Waiting for the uploads (#78).** `DraftStore.settleImages(draftId, signal?)` waits until no upload
the draft shows (its cover, gallery, or body) is in flight, then answers `{ failed, fields }`: how
many shown uploads will not be saved, and in which fields (`cover`, `media`, `body`, each once). An
image removed while it waits stops counting. An aborted `signal` ends the wait, never the uploads,
and the call rejects with an `AbortError`. `TextEditorProvider` provides it to publish as
`PublishUploadsContext`
([`publish-uploads.ts`](../../apps/www/src/compositions/editor/publish-uploads.ts)). Publish's local
check counts what the last save will carry once the uploads settle (`afterUploadsSettle` in
`saved-images.ts`): a stored asset, or an upload on its way or ready.

| What the draft shows                                                       | `settleImages`                                     |
| -------------------------------------------------------------------------- | -------------------------------------------------- |
| no upload (stored images only, or none)                                    | at once, `{ failed: 0 }`                           |
| an upload checking, waiting for the draft, queued, uploading or processing | waits                                              |
| ready uploads only                                                         | `{ failed: 0 }`                                    |
| a failed upload                                                            | counts 1, its field named                          |
| a canceled upload (undo brought its node back)                             | counts 1                                           |
| an upload of another page (`foreign`)                                      | counts 1                                           |
| an upload waiting for a first save that stopped (it does not go on alone)  | counts 1                                           |
| a failed upload nothing shows any more                                     | not counted                                        |
| the images end during the wait (layout unmounts, draft dropped)            | every shown upload counts; no new images are built |
| `signal` aborted, before or during the wait                                | rejects with an `AbortError`                       |

**Leaving with images.** `DraftStore.imageLeaveRisk()` counts, once each across the layout's
sessions, the uploads a leave would lose: `uploading` (checking, waiting for the draft, queued,
uploading, processing: leaving cancels them) and `failed` (failed, canceled, or waiting on a first
save that stopped, and still shown). It reads the images without building them
(`LiveImages.leaveRisk`). `leaveRisk('navigate')` and `leaveRisk('close')` count it, so leaving
Create opens the leave dialog and closing the tab the browser's prompt. The dialog:

| At risk                     | Title                                              | Description                                                                    |
| --------------------------- | -------------------------------------------------- | ------------------------------------------------------------------------------ |
| one upload on its way       | An image is still uploading                        | If you leave now, it won't be added to your draft.                             |
| several on their way        | Images are still uploading                         | If you leave now, they won't be added to your draft.                           |
| on its way and failed       | An image is still uploading                        | If you leave now, they won't be in your draft.                                 |
| only failed (one / several) | An image didn't upload / Some images didn't upload | If you leave now, it / they won't be in your draft.                            |
| an image and a save         | (by the images, as above)                          | Your latest changes and an image upload (some image uploads) aren't saved yet. |

Its buttons are Keep editing and Leave; focus returns to the link that was followed, as for every
leave.

**A newer listing.** `session.setImageListing(listing)` hands a newer `asset.listForDraft` answer to
the session at any time: what `resolve` answers follows it at once, and images built later start
from it. `loadSilently` calls it; #72's reload after a conflict can call it the same way. An image
moves between drafts never: an upload belongs to the session it was added in, and lands there even
while another draft is on screen.

**What an image shows.** `useImageViews(refs)` resolves references and re-renders on `version()`.
`srcOf(view)` is the only address an image is drawn from: the stored image, the ready upload's, or
the preview made in this tab while it uploads; a node's or a pasted fragment's own `url` never is.
[`ImageStatus`](../../apps/www/src/components/images/ImageStatus.tsx) draws the rest over the frame:

| State                     | Shows                                                              |
| ------------------------- | ------------------------------------------------------------------ |
| queued                    | "Waiting to upload…"                                               |
| uploading                 | a `progressbar` named "Uploading <name>", with its value           |
| processing                | a `progressbar` named "Processing <name>", no value, "Processing…" |
| waiting for the draft     | the wait's line, Retry when the wait offers it                     |
| failed                    | the failure's line, Retry when it is retryable                     |
| canceled                  | "Upload canceled.", Retry                                          |
| missing, unknown, foreign | their line; Remove is offered for all but `unknown`                |

`<name>` is "cover" or "image N", so every bar and button says which image. The bar while processing
pulses only when the reader allows motion (`motion-safe`). The lines are plain text. Each surface
(the cover chip, the publish cover field, the gallery, the article) has one
[`ImageAnnouncer`](../../apps/www/src/components/images/ImageAnnouncer.tsx): a polite live region
mounted empty with the surface, which receives each message as it happens ("Cover: …", "Image 2:
…"): a failure, a wait the author can act on, a cancel, and the surface's own note (the gallery's
overflow, a paste's note, the publish field's one-cover note). An image is named by its place: in
the gallery among the gallery's images, in the article among the body's image nodes in document
order (a stored image and one with only a `url` count). Images whose lines change in one render are
said in one message, each by its name. Every occurrence is said: when what the message said stops
showing (Retry starts the upload again, a note clears, the image leaves), the region empties, so the
same failure after a new attempt, or the same note set anew, is said again. What an image or the
note showed when the surface mounted is not said. Retry moves focus to that image's Remove (the
chip's, the field's, the tile's, the article frame's) before its button goes.

**Previews.** Every preview the session makes is released: when the stored image has drawn (`load`)
or failed to (`error`); when nothing shows the upload any more (Remove, a replaced cover, a cut);
and when the session goes.

**One session object.** A draft session hands every surface one `SessionImages` for its life
([`live-images.ts`](../../apps/www/src/compositions/editor/live-images.ts)). The layout's unmount
ends the uploads behind it; its next use builds new ones. React's strict mode, on under `next dev`,
runs that unmount between its two mounts, and a scope that kept what it read would otherwise hand
out disposed images until something else rendered it.

**The cover and the gallery.** `Draft.cover` is `{ assetId }`, `{ uploadId, replaces }` or null, and
`Draft.media` a list of `ImageRef`; a loaded draft's stored ids arrive as `{ assetId }`. The rules,
in [`cover.ts`](../../apps/www/src/compositions/editor/cover.ts):

- Choosing a file uploads it; the new cover replaces the one that stands: a stored cover, a ready
  upload's asset, or what an unfinished upload replaced (that upload is canceled).
- A save writes the standing cover until the replacement is ready (`savedCoverOf` in
  [`saved-images.ts`](../../apps/www/src/compositions/editor/saved-images.ts)), so a failed
  replacement never loses the stored one.
- Remove on an unfinished replacement (uploading, failed, canceled) cancels it and shows the earlier
  cover again. Remove on a cover with no upload in flight clears it.

The chip and the publish field both read it through `useCover`. The gallery
([`gallery.ts`](../../apps/www/src/app/create/post-composer/gallery.ts)) appends one upload per
picked file up to `MEDIA_LIMIT`; an image still uploading, or failed and not removed, holds its
place, and the files past the limit are not uploaded ("A post holds up to 10 images. N weren't
added."). Remove takes the reference out, cancels its upload when no other tile shows it, and moves
focus to the next tile's Remove. Every picker's `accept` is `IMAGE_ACCEPT`, built from
`IMAGE_TYPES`.

**The body's images.** An article's image node holds `{ assetId }` or `{ uploadId }` and nothing
else. Every save projects the body for `draft.save`
([`saved-images.ts`](../../apps/www/src/compositions/editor/saved-images.ts)): a saved image node
holds exactly `type`, `id`, `assetId` and `children`; a ready upload is written as its asset; an
`uploadId` not ready (or failed, canceled, foreign) and a node with only a `url` are left out, and a
parent left empty goes with them. The cover is written as its asset id once ready, else the cover it
replaces (or none); the gallery as its stored images and ready uploads, in order. Every way in (the
pickers, a drop, a paste of files) calls `insertImageUploads`, which starts one upload per file; a
pasted fragment keeps a reference only when `dropsOnPaste` lets it, and never its `url`. The article
editor cancels an upload once no node shows it, on any edit. See
[Article editor](article-editor.md).

**The transport.** [`transport.ts`](../../apps/www/src/lib/uploads/transport.ts) makes the three
calls. `createUpload` and `confirm` go through `createUploadClient()` from `@hux/trpc/react`
([`links.ts`](../../packages/trpc/src/react/links.ts)): an `httpLink`, one request per call and
never a batch, built from `apiLinkOptions()`, the same address, transformer, and headers the main
client uses. Once #71's `splitLink` lands it can become a second condition there. A failed call
reaches the machine as an `UploadCallError` holding only `{ kind, reason, status }`: a call with no
answer is `network`, a refusal keeps `error.data.reason` and the HTTP status, and nothing keeps the
message.

The PUT ([`put.ts`](../../apps/www/src/lib/uploads/put.ts)) uses `XMLHttpRequest`, the one browser
call that reports upload progress. It sends exactly the headers `createUpload` signed (the sniffed
`content-type`) and no other, stops on the session's abort, and gives up after 30 s with no progress
while online (`stalled`); time offline does not count. A 403 is a refusal the machine answers with a
new address, a 5xx is the server, an error event is the network.

`transport.test.ts` sends the three calls through the real upload client and transport to the
route's handler with a memory store, and checks there is no batch.

**The uploads bucket's CORS rule.** The browser PUTs across origins, so the uploads bucket needs:

```xml
<CORSConfiguration>
  <CORSRule>
    <AllowedOrigin>https://<the production origin></AllowedOrigin>
    <AllowedOrigin>http://localhost:3000</AllowedOrigin>
    <AllowedMethod>PUT</AllowedMethod>
    <AllowedHeader>content-type</AllowedHeader>
    <MaxAgeSeconds>3000</MaxAgeSeconds>
  </CORSRule>
</CORSConfiguration>
```

Preview origins: to decide with the account. The images bucket needs no rule: an `<img>` reads it
without CORS. `r2.test.ts` checks the rule against the S3 gateway: the app's origin passes the
preflight and its signed PUT answers with the origin allowed; another origin gets 403. On the
owner's list for the real bucket: the rule itself, and whether R2 checks a signed PUT's expiry when
the PUT starts or when it ends (the machine assumes the start, and leaves 15 s).

**Trying uploads locally.** `node scripts/local-storage.mjs [--origin http://localhost:3000]` starts
the gateway the storage tests use, pinned by digest, on 127.0.0.1 only, with keys made for the run;
creates `hux-uploads` with the CORS rule for the origin and `hux-images` readable by anyone; and
prints the variables to give the app (`R2_ENDPOINT` and the rest). It refuses an `R2_ENDPOINT` or an
origin that is not this machine. Ctrl-C removes the container. Nothing in CI needs it. Try the
uploads through the app server (`asset.createUpload`, the PUT, `asset.confirm` from a signed-in
page), not only the storage tests: the server's fetch is not the one the tests call.

### The cleanup

`cleanupAssets` ([`usecases/asset/cleanup.ts`](../../packages/trpc/src/usecases/asset/cleanup.ts))
runs once a day from `GET /api/cron/assets`, on the root database with no transaction.

- It removes pending and refused assets older than 24 hours, with `u/<id>` and, when a key was
  recorded, `i/<key>`; and ready assets older than 24 hours that no draft and no post holds (a
  draft's delete sets `draft_id` null; publish sets `post_id`), with `i/<key>`. An asset that a
  post's or a draft's cover points at is never removed, whatever is recorded on the asset:
  `posts.cover_asset_id` is `ON DELETE RESTRICT`, and a cover is not always attached by publish.
- Objects first, then the row, and the row only if it is still as it was listed. A row deleted first
  would leave an object nothing can find. Deleting a missing object succeeds, so a run cut short is
  finished by the next. A row whose object delete failed stays for the next run. A row the database
  will not delete is counted in `failedRows` and skipped; the run goes on, and the next run lists it
  again.
- `CLEANUP_BATCH` (100) rows a query, `CLEANUP_CONCURRENCY` (8) rows' objects at once, until both
  queries return less than a batch or `CLEANUP_BUDGET_MS` (50 s) runs out; then `more: true`, and
  the next day goes on.
- One info line, `asset cleanup`: `removedPending`, `removedRefused`, `removedOrphans`,
  `failedObjects`, `failedRows`, `more`, `durationMs`; `storage`, the
  `{ operation, kind, status, code }` of the first failed object delete; and `row`, the
  `{ type, code }` of the first failed row delete (the error's class and SQLSTATE). Counts and codes
  only, never an error message.

The route
([`apps/www/src/app/api/cron/assets/route.ts`](../../apps/www/src/app/api/cron/assets/route.ts))
compares `Authorization: Bearer <CRON_SECRET>` in constant time on SHA-256 digests. It answers 401
with no body when the header is missing or wrong or `CRON_SECRET` is unset, 503
`{ "error": "storage-unavailable" }` with no storage, 200 with the counts, and 500 with no detail,
each with `Cache-Control: no-store`. `maxDuration` is 60. [`vercel.json`](../../vercel.json) at the
repository root schedules it at 04:17 UTC. Vercel runs crons on production deployments only.

### Configuration

| Variable                                                                                                                | When                | Notes                                                                         |
| ----------------------------------------------------------------------------------------------------------------------- | ------------------- | ----------------------------------------------------------------------------- |
| `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_UPLOADS_BUCKET`, `R2_IMAGES_BUCKET`, `IMAGES_BASE_URL` | all or none         | A partial set fails `next build`, naming the missing variables, never a value |
| `R2_ENDPOINT`                                                                                                           | never in production | Replaces the account's endpoint, for a local S3-compatible server             |
| `CRON_SECRET`                                                                                                           | the cron route      | Unset, the route answers 401                                                  |

- With none set (a developer without Cloudflare access, CI, the tests), the app runs: the upload
  calls answer `storage-unavailable` and the cron route 503.
- Read once, at import, in
  [`apps/www/src/lib/config/storage.ts`](../../apps/www/src/lib/config/storage.ts), as
  `config/server.ts` reads the rest. None set builds. A partial set throws `StorageConfigError`
  while `next build` collects page data for `/api/trpc/[trpc]` and `/api/cron/assets`, so the build
  fails with `Object storage is partly configured. Missing: IMAGES_BASE_URL` (for example) and no
  deployment starts half configured. No request throws for it.
- The storage reaches the API through `trpcDependencies()` in
  [`apps/www/src/lib/trpc/dependencies.ts`](../../apps/www/src/lib/trpc/dependencies.ts), which both
  the route's handler and the in-process caller (`getServerTRPC()`) read, so a Server Component's
  `asset.listForDraft` sees the same bucket as the browser's.
- The service calls `fetch(url, { method, headers, body, signal })`, never with a `Request` that
  carries a body (`SignedRequest` in [`send.ts`](../../packages/trpc/src/services/storage/send.ts)).
  In a route handler `globalThis.fetch` is the framework's patched fetch, which rebuilds a `Request`
  input from its body stream: the PUT then leaves with `transfer-encoding: chunked` and no
  `content-length`, and an S3 API answers 411, so no image could be confirmed. An init's body is
  passed on as it is, and the bytes keep their length. Each attempt still signs afresh. `r2.test.ts`
  runs the whole contract a second time through a fetch that rebuilds a `Request` input as the patch
  does.
- The names are in `turbo.json`'s `globalEnv` and in `apps/www/.env.example`.
- The tRPC route sets `maxDuration = 60`. Its test checks that the claim (120 s) outlives it by 30 s
  or more and that the confirm budget (45 s) ends inside it.
- `sharp` and `aws4fetch` stay out of the browser bundle. After `yarn workspace @hux/www build`,
  `grep -rlE 'aws4fetch|@img/sharp|libvips|VipsForeignLoad|sharp\.(block|unblock|concurrency)' apps/www/.next/static`
  prints nothing; each marker is found in `.next/server`. CI runs this check after the build and
  fails the job on a match ([CI](ci.md#the-browser-bundle)).

### Checks against the real bucket

The tests use the in-memory store and an S3-compatible container; neither is R2.
[`scripts/r2-smoke.mjs`](../../scripts/r2-smoke.mjs) runs the upload path against a real bucket pair
with the app's own built code (`yarn build` first). It reads the six storage variables from the
environment, refuses buckets whose names lack `preview` unless given `--production`, prints only
`step: PASS|FAIL <status>`, and deletes every object it wrote.

| Step                  | Passes when                                                                                          |
| --------------------- | ---------------------------------------------------------------------------------------------------- |
| `put-and-confirm`     | a signed PUT is accepted (200), and the object is read, re-encoded, and written to the images bucket |
| `type-bound`          | a PUT with another content type than signed is refused (403)                                         |
| `length-bound`        | a PUT longer than signed is refused (403). Cloudflare does not document this binding                 |
| `expired`             | a PUT on an expired URL is refused (403)                                                             |
| `head-public`         | the image host serves the image: 200, `image/png`, `nosniff`, and the immutable cache header         |
| `upload-not-public`   | the image host answers 404 for an upload key                                                         |
| `cleanup-own-objects` | the script's own objects are deleted                                                                 |

Against the S3-compatible test container, the first four steps pass and the two public ones fail, as
there is no image host. Still to check by hand on a preview deployment, with a signed-in browser:

- an upload and a confirm from the preview's origin (CORS);
- a real phone photograph, and its stored size against the upload;
- sharp running on Vercel: one confirm's duration and memory in the function's logs;
- the worst cases measured here (the 50 MP noise JPEG, the 100 MP animated WebP, the 50 MP
  two-colour PNG), timed on the preview against the 2 to 2.5 times estimate.

### Measurements

Measured in a container with 1 CPU and 2 GB (the size of a Vercel Hobby function), sharp 0.35.6 and
libvips 8.18.8, on an Apple Silicon host, one process per case:

| Case (every input within the limits)                    | Time       | Peak memory  | Output vs input       |
| ------------------------------------------------------- | ---------- | ------------ | --------------------- |
| 50 MP photo-like JPEG, mozjpeg                          | 4.65 s     | 417 MB       | 0.62×                 |
| same, without mozjpeg                                   | 0.81 s     | 385 MB       | 0.78×                 |
| 50 MP noise JPEG at q23, 9.6 MiB (worst JPEG)           | 9.00 s     | 530 MB       | 1.50×                 |
| same, Display P3 path                                   | 9.51 s     | 528 MB       | 1.50×                 |
| same, without mozjpeg                                   | 0.98 s     | 394 MB       | 1.60×                 |
| 50 MP two-colour palette noise PNG, 6.0 MiB (worst PNG) | 2.91 s     | 313 MB       | 1.24×                 |
| 50 MP two-colour truecolour noise PNG, 8.5 MiB          | 2.60 s     | 106 MB       | 1.14×                 |
| 50 MP two-level grey noise PNG, 8.9 MiB                 | 2.63 s     | 109 MB       | 1.17×                 |
| 16 MP two-level grey noise PNG                          | 0.89 s     | 86 MB        | 1.17×                 |
| 50 MP palette PNG (smooth)                              | 0.87 s     | 307 MB       | 1.02×                 |
| 50 MP truecolour PNG (smooth)                           | 0.69 s     | 100 MB       |                       |
| 50 MP 16-bit PNG, written at 8 bits                     | 0.85 s     | 107 MB       | 0.53×                 |
| 6 MP photo-like PNG, 9.4 MiB                            | 0.33 s     | 96 MB        | 0.96×                 |
| 2560 × 1600 screenshot PNG                              | 0.04 s     | 76 MB        | 1.00×                 |
| GIF, 100 MP in all frames                               | 6.0 s      | ≤ 181 MB     | 1.00×                 |
| WebP, 100 MP in all frames                              | 8.0–8.75 s | ≤ 541 MB     | 1.06–1.14×            |
| 12 MP JPEG saved at q60 / q75 / q92, mozjpeg q85        | about 1 s  | about 155 MB | 1.18× / 1.04× / 0.62× |

PNGs are written at zlib level 6. The same container at level 9, for comparison: the 50 MP
two-colour palette noise took 53.3 s, the 16 MP grey noise 15.6 s, the photo-like PNG 0.50 s
(1.00×), and the screenshot 0.07 s (0.65×).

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
- **PNG at zlib level 6, not 9.** Level 9 is pathological on some valid uploads: a 50 MP two-colour
  noise PNG of 6 MiB took 53 s at level 9 and 2.9 s at level 6, and would have held the only slot
  until the timeout refused it. Level 6 costs a few percent of size on typical images (a screenshot
  came out at 1.00× of its input instead of 0.65×).
- **No second encode for a JPEG that grows.** See Limits.
- **Limits tested from headers.** The tests build headers that claim a large size, so no test
  decodes a large image.
- **Two buckets, not one.** The browser writes only to the private uploads bucket; only the server
  writes to the public images bucket. The ticket had the re-encode replace the upload in place.
- **`asset.confirm` runs without an enclosing transaction**, so no pooled connection is held over
  storage calls and the re-encode; every write is conditional instead (see The calls).
- **A claim, a `refused` status with its reason, and a key recorded before the write.** Together
  they make a retry, two confirms at once, and the cleanup safe without a transaction.
- **200 uploads per author per 24 hours, refused ones counted**, exact under the advisory lock. A
  refused row is kept 24 hours so a loop of bad files stays bounded.
- **A mismatched type is refused with its own message**, not accepted as what it is.
- **A batched confirm is refused on the server**, so a client mistake shows in development rather
  than as lost answers.
- **The draft is locked `FOR KEY SHARE` in `createUpload`**, so a draft deleted at the same time
  gives `draft-not-found`, never a foreign-key fault.

## Limits

- **A stored asset id is written as it is** (see `resolve` above). A listing older than the draft
  only draws a picture the server holds as "This image is no longer available.", with Remove, and
  its save goes through. The refusal, `draft-image-not-usable` ("An image in the cover or gallery
  can't be used. Remove it to keep saving."), needs an id the server does not hold as this draft's
  ready image, and no path in the app produces one today: an asset belongs to its draft from upload,
  stays while the draft lives, and a restored copy's ids were confirmed for this draft.

- **Processing stops after `IMAGE_TIMEOUT_SECONDS` (30 s)**, with sharp's `timeout()`, and the
  upload is refused with `asset-processing-timeout`. It covers decoding, the truecolour PNG writer,
  and the WebP writer. The worst case it can stop is the 100 MP animated WebP: 8.75 s here, about 22
  s on the Vercel estimate.
- **Not stopped by the timeout:** mozjpeg's last pass, the GIF writer's, and the palette PNG
  writer's quantisation. They run after libvips's last progress signal: with a 1 s limit, a 25 MP
  noise JPEG finished after 6.1 s and a 36 MP palette PNG after 1.8 s. GIF comes out only from GIF
  in, so the GIF writer's worst case is a noise GIF under the 10 MiB upload limit (about 7 MP of
  256-colour noise, or 23 MP of two-colour noise): 0.9 to 2.1 s on a laptop. For those only the
  pixel and byte limits bound the time. Their measured worst cases (JPEG 9.5 s, GIF 6.0 s, palette
  PNG 2.9 s) stay inside the 45 s confirm budget on the Vercel estimate.
- **The Vercel CPU is assumed 2 to 2.5 times slower** than the measurements above, so the worst
  accepted image (the 50 MP noise JPEG) takes about 20 to 24 s there. The confirm budget stays at 45
  s. To be measured on a preview deployment.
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
- **A removed image can stay cached for up to a year** in Cloudflare and in browsers, because it is
  served `immutable`. Purging is not built.
- **Images removed from a draft that still exists stay** until the draft is deleted or published:
  the cleanup removes only ready images that no draft and no post holds.
- **A ready row whose object was deleted out of band is not detected.** This code never makes one:
  the image is written before the row is marked ready, and a lost-row confirm deletes nothing when
  the row is ready.
- **The cron runs on production deployments only**, as Vercel runs crons. Preview buckets rely on
  their lifecycle rules.
- **`aws4fetch` is quiet upstream** (last release 2024-08). It is used only to sign, so a
  replacement touches `r2.ts` alone.
- **Publish attaches every asset a post uses.** `post.publish` walks the whole body, the cover, and
  the media for asset ids and passes them to `AssetRepository.attachToPost`
  (`packages/trpc/src/usecases/post/publish.ts`). A body image node carries its asset id, not only
  its URL. An image left out of `attachToPost` would be removed by the cleanup a day after its draft
  is deleted.
- **No alt text.** The editor has no field for it, and the post page draws every image with `alt=""`
  (follow-up: “feat: alt text for a post's images”).
- **One stored file per image, at the upload's own pixel size** (the encoder table above). The post
  page draws the cover and a single body image with `next/image` and `unoptimized`, and a gallery
  with a plain `img` (`compositions/card/PostMediaGallery.tsx`), so every reader downloads the
  stored file whatever its size on screen. Width and height are recorded on each asset for that work
  (follow-up: “feat: serve a post's images at the size they are shown”).
- **Not yet checked against the real bucket:** an upload and a confirm from a deployed origin
  (CORS), a real phone photograph, sharp on Vercel, and the worst cases timed there; see "Checks
  against the real bucket" (follow-up: “chore: check uploads against the real Cloudflare bucket in a
  deployed app”).
