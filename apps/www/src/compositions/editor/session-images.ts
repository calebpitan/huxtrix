import { createUploadClient } from '@hux/trpc/react'

import { createSessionImages } from '@/lib/uploads/images'
import type { UploadQueue } from '@/lib/uploads/queue'
import {
  type DraftGate,
  type Network,
  type UploadTransport,
  browserNetwork,
  createUploadSession,
} from '@/lib/uploads/session'
import { createUploadTransport } from '@/lib/uploads/transport'

import type { DraftSession, SessionImagesFactory } from './draft-store'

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
 * The draft an upload of `session` waits for. A draft the server holds (revision 1 or more) has
 * its id at once. A new draft waits as `not-saved`: until #71's save lands nothing stores it from
 * here, and with it this becomes `draftGateOf` over the save session.
 */
export function sessionDraftGate(session: DraftSession): DraftGate {
  return {
    get draftId() {
      const snapshot = session.getSnapshot()
      return snapshot.revision > 0 ? snapshot.draftId : null
    },
    wait: { kind: 'stopped', reason: 'not-saved' },
    ensureStored: () => undefined,
    subscribe: (listener) => session.subscribe(listener),
  }
}

/**
 * Builds each session's images from `deps`, read once, on the first session that needs them, so
 * no client is made for a page that never shows an image.
 */
export function sessionImagesFactory(deps: () => ImageUploadDeps): SessionImagesFactory {
  let held: ImageUploadDeps | null = null
  return ({ session, listing, onBodyChanged }) => {
    held ??= deps()
    const { transport, network, queue } = held
    return createSessionImages({
      listing,
      onBodyChanged,
      createUploads: (onReady) =>
        createUploadSession({
          transport,
          network,
          queue,
          draft: sessionDraftGate(session),
          onReady,
        }),
    })
  }
}
