import { createUploadClient } from '@hux/trpc/react'

import { draftGateOf } from '@/lib/uploads/draft-gate'
import { createSessionImages } from '@/lib/uploads/images'
import type { UploadQueue } from '@/lib/uploads/queue'
import {
  type Network,
  type UploadTransport,
  browserNetwork,
  createUploadSession,
} from '@/lib/uploads/session'
import { createUploadTransport } from '@/lib/uploads/transport'

import type { SessionImagesFactory } from './draft-store'

/** What a session's uploads are sent with. Tests pass their own. */
export interface ImageUploadDeps {
  transport: UploadTransport
  network?: Network
  queue?: UploadQueue
}

/** The app's own: the unbatched upload client, the browser's online flag, the tab's queue */
export function browserUploadDeps(): ImageUploadDeps {
  return { transport: createUploadTransport(createUploadClient()), network: browserNetwork() }
}

/**
 * Builds each session's images from `deps`, read once, on the first session that needs them, so
 * no client is made for a page that never shows an image. An upload of a draft the server does not
 * hold yet waits at the session's gate (`draftGateOf`): it asks for the first save, and starts by
 * itself once the draft has its id.
 */
export function sessionImagesFactory(deps: () => ImageUploadDeps): SessionImagesFactory {
  let held: ImageUploadDeps | null = null
  return ({ session, listing, onReady }) => {
    held ??= deps()
    const { transport, network, queue } = held
    return createSessionImages({
      listing,
      onReady,
      createUploads: (onUploadReady) =>
        createUploadSession({
          transport,
          network,
          queue,
          draft: draftGateOf(session),
          onReady: onUploadReady,
        }),
    })
  }
}
