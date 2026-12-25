import { type Network, type PendingUpload, UploadCallError, browserNetwork } from './session'

/** A PUT with no progress for this long, online, is given up and counts as a failed attempt */
export const STALL_LIMIT_MS = 30_000

export interface PutOptions {
  signal: AbortSignal
  onProgress: (sent: number, total: number) => void
  network?: Network
  /** Defaults to the browser's own */
  createRequest?: () => XMLHttpRequest
  stallMs?: number
}

const stopped = () => new DOMException('The upload was stopped.', 'AbortError')

/**
 * Sends `file` to the signed address with XMLHttpRequest, the one browser call that reports upload
 * progress. Sends exactly the headers the server signed and no other. Ends early on abort, on a
 * stall (no progress for `STALL_LIMIT_MS` while online; time offline does not count), and on a
 * refusal. Its errors are `UploadCallError`s: the address never appears in one.
 */
export function sendPut(pending: PendingUpload, file: Blob, options: PutOptions): Promise<void> {
  const network = options.network ?? browserNetwork()
  const stallMs = options.stallMs ?? STALL_LIMIT_MS
  if (options.signal.aborted) return Promise.reject(stopped())
  const request = options.createRequest?.() ?? new XMLHttpRequest()

  return new Promise<void>((resolve, reject) => {
    let timer: ReturnType<typeof setTimeout> | undefined
    let settled = false

    const watch = () => {
      clearTimeout(timer)
      if (settled || !network.online()) return
      timer = setTimeout(() => {
        request.abort()
        finish(new UploadCallError({ kind: 'stalled' }))
      }, stallMs)
    }
    const stopWatching = network.subscribe(watch)

    const onAbort = () => {
      request.abort()
      finish(stopped())
    }

    function finish(error?: Error) {
      if (settled) return
      settled = true
      clearTimeout(timer)
      stopWatching()
      options.signal.removeEventListener('abort', onAbort)
      if (error) reject(error)
      else resolve()
    }

    options.signal.addEventListener('abort', onAbort, { once: true })

    request.upload.addEventListener('progress', (event) => {
      watch()
      options.onProgress(event.loaded, event.lengthComputable ? event.total : file.size)
    })
    request.addEventListener('load', () => {
      const status = request.status
      if (status >= 200 && status < 300) return finish()
      if (status >= 500) return finish(new UploadCallError({ kind: 'server' }))
      finish(new UploadCallError({ kind: 'refused', reason: null, status }))
    })
    request.addEventListener('error', () => finish(new UploadCallError({ kind: 'network' })))
    request.addEventListener('timeout', () => finish(new UploadCallError({ kind: 'network' })))

    request.open('PUT', pending.uploadUrl)
    for (const [name, value] of Object.entries(pending.headers)) {
      request.setRequestHeader(name, value)
    }
    request.send(file)
    watch()
  })
}
