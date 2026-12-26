/**
 * Where an object lives. `uploads` is private: the browser writes to it through a signed PUT and
 * nothing public reads it. `images` is public through the image host, and only the server writes
 * to it. See docs/internal/uploads.md.
 */
export type Bucket = 'uploads' | 'images'

/** The storage calls, as named in logs, errors, and the retry policy. */
export type StorageOperation = 'head' | 'read' | 'write' | 'delete'

export interface SignedUpload {
  /** The signed PUT URL. It is a credential until it expires: never log it. */
  url: string
  /** The headers the browser must send with the PUT, exactly as given */
  headers: { 'content-type': string }
  expiresAt: Date
}

export interface SignUploadInput {
  /** The key in the uploads bucket */
  key: string
  contentType: string
  /** The exact byte size the PUT must carry */
  byteSize: number
  expiresInSeconds: number
}

export interface StoredObject {
  byteSize: number
  contentType: string | undefined
  cacheControl: string | undefined
}

export interface ObjectMetadata {
  contentType: string
  cacheControl: string
}

export interface CallOptions {
  /** Cuts the call short, retries included: a confirm's overall deadline. */
  signal?: AbortSignal
}

/**
 * Object storage, as the use cases see it. The R2 implementation is `createR2Storage`; tests use
 * `createMemoryStorage` from `@hux/trpc/testing`. Both pass the same contract suite.
 *
 * Bodies are buffers, not streams: an image is decoded whole anyway, and every read is capped.
 */
export interface Storage {
  /** Signs a PUT to the uploads bucket that binds the content type, the byte size, and expiry. */
  signUpload(input: SignUploadInput): Promise<SignedUpload>
  /** The object's size and type, or `null` when there is none */
  head(bucket: Bucket, key: string, options?: CallOptions): Promise<StoredObject | null>
  /**
   * The object's bytes, or `null` when there is none. Fails with `ObjectTooLargeError` as soon as
   * more than `maxBytes` arrive, without reading the rest.
   */
  read(
    bucket: Bucket,
    key: string,
    maxBytes: number,
    options?: CallOptions,
  ): Promise<Uint8Array | null>
  write(
    bucket: Bucket,
    key: string,
    body: Uint8Array,
    metadata: ObjectMetadata,
    options?: CallOptions,
  ): Promise<void>
  /** Succeeds when the object is already gone. */
  delete(bucket: Bucket, key: string, options?: CallOptions): Promise<void>
  /** The public URL of a key in the images bucket, on the image host */
  publicUrl(key: string): string
}
