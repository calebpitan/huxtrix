#!/usr/bin/env node
// Checks the upload path against a real R2 bucket pair, with the app's own storage and image code
// from packages/trpc/dist (run `yarn build` first). See "Checks against the real bucket" in
// docs/internal/uploads.md.
//
//   node scripts/r2-smoke.mjs                # refuses a bucket whose name lacks "preview"
//   node scripts/r2-smoke.mjs --production   # allows the production buckets
//
// Reads R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, R2_UPLOADS_BUCKET, R2_IMAGES_BUCKET,
// IMAGES_BASE_URL, and R2_ENDPOINT and R2_REGION if set (a local test server only), from the
// environment. Prints one line per step,
// `step: PASS|FAIL <http status>`, and never a URL, key, or value. Deletes every object it wrote.
import { randomBytes } from 'node:crypto'
import { registerHooks } from 'node:module'

import sharp from 'sharp'

// The build writes imports without an extension, for the app's bundler. Node needs one, so a
// relative import that does not resolve as written is tried as `.js`, then as `/index.js`.
registerHooks({
  resolve(specifier, context, nextResolve) {
    try {
      return nextResolve(specifier, context)
    } catch (error) {
      if (!specifier.startsWith('.')) throw error
      try {
        return nextResolve(`${specifier}.js`, context)
      } catch {
        return nextResolve(`${specifier}/index.js`, context)
      }
    }
  },
})

const dist = '../packages/trpc/dist/services'
const { newAssetImageKey } = await import(`${dist}/asset/keys.js`)
const { MAX_UPLOAD_BYTES } = await import(`${dist}/image/limits.js`)
const { processImage } = await import(`${dist}/image/process.js`)
const { createR2Storage, r2Endpoint } = await import(`${dist}/storage/r2.js`)

const NAMES = [
  'R2_ACCOUNT_ID',
  'R2_ACCESS_KEY_ID',
  'R2_SECRET_ACCESS_KEY',
  'R2_UPLOADS_BUCKET',
  'R2_IMAGES_BUCKET',
  'IMAGES_BASE_URL',
]

const missing = NAMES.filter((name) => !process.env[name])
if (missing.length > 0) {
  console.error(`Missing: ${missing.join(', ')}`)
  process.exit(2)
}

const env = Object.fromEntries(NAMES.map((name) => [name, process.env[name] ?? '']))
const production = process.argv.includes('--production')
if (
  !production &&
  !(env.R2_UPLOADS_BUCKET.includes('preview') && env.R2_IMAGES_BUCKET.includes('preview'))
) {
  console.error('Both bucket names must contain "preview", or pass --production.')
  process.exit(2)
}

const config = {
  endpoint: process.env.R2_ENDPOINT || r2Endpoint(env.R2_ACCOUNT_ID),
  // R2 takes `auto`. A local S3-compatible server given in R2_ENDPOINT may need its own region.
  region: (process.env.R2_ENDPOINT && process.env.R2_REGION) || 'auto',
  accessKeyId: env.R2_ACCESS_KEY_ID,
  secretAccessKey: env.R2_SECRET_ACCESS_KEY,
  uploadsBucket: env.R2_UPLOADS_BUCKET,
  imagesBucket: env.R2_IMAGES_BUCKET,
  imagesBaseUrl: env.IMAGES_BASE_URL,
}

const storage = createR2Storage(config)
// The signer dates expiry from this clock: an hour back makes a 1 s URL long expired.
const pastStorage = createR2Storage(config, { now: () => new Date(Date.now() - 3_600_000) })

const run = `smoke-${randomBytes(6).toString('hex')}`
const written = { uploads: new Set(), images: new Set() }
let failed = false

function report(step, pass, status) {
  if (!pass) failed = true
  console.log(`${step}: ${pass ? 'PASS' : 'FAIL'}${status === undefined ? '' : ` ${status}`}`)
}

async function put(signed, body, contentType) {
  const response = await fetch(signed.url, {
    method: 'PUT',
    headers: { 'content-type': contentType },
    body,
  })
  await response.arrayBuffer()
  return response.status
}

async function sign(key, contentType, byteSize, store = storage, expiresInSeconds = 300) {
  written.uploads.add(key)
  return store.signUpload({ key, contentType, byteSize, expiresInSeconds })
}

const png = await sharp({
  create: { width: 64, height: 48, channels: 3, background: { r: 200, g: 40, b: 90 } },
})
  .png()
  .toBuffer()

async function step(name, body) {
  try {
    await body()
  } catch (error) {
    // The class name only: a message could hold a URL.
    report(name, false, error instanceof Error ? error.name : 'error')
  }
}

let imageKey

await step('put-and-confirm', async () => {
  // What the browser and asset.confirm do, without the database.
  const uploadKey = `u/${run}-ok`
  const status = await put(await sign(uploadKey, 'image/png', png.byteLength), png, 'image/png')
  const head = await storage.head('uploads', uploadKey)
  const bytes = await storage.read('uploads', uploadKey, MAX_UPLOAD_BYTES)
  const image = await processImage(bytes, 'image/png')
  imageKey = newAssetImageKey(image.contentType)
  written.images.add(imageKey)
  await storage.write('images', imageKey, image.body, {
    contentType: image.contentType,
    cacheControl: 'public, max-age=31536000, immutable',
  })
  report('put-and-confirm', status === 200 && head?.byteSize === png.byteLength, status)
})

await step('type-bound', async () => {
  const signed = await sign(`u/${run}-type`, 'image/png', png.byteLength)
  const status = await put(signed, png, 'image/jpeg')
  report('type-bound', status === 403, status)
})

await step('length-bound', async () => {
  const signed = await sign(`u/${run}-length`, 'image/png', png.byteLength)
  const status = await put(signed, Buffer.concat([png, Buffer.alloc(16)]), 'image/png')
  report('length-bound', status === 403, status)
})

await step('expired', async () => {
  const signed = await sign(`u/${run}-expired`, 'image/png', png.byteLength, pastStorage, 1)
  const status = await put(signed, png, 'image/png')
  report('expired', status === 403, status)
})

await step('head-public', async () => {
  if (!imageKey) return report('head-public', false)
  const response = await fetch(storage.publicUrl(imageKey), { method: 'HEAD' })
  const pass =
    response.status === 200 &&
    response.headers.get('content-type') === 'image/png' &&
    response.headers.get('x-content-type-options') === 'nosniff' &&
    (response.headers.get('cache-control') ?? '').includes('immutable')
  report('head-public', pass, response.status)
})

await step('upload-not-public', async () => {
  const response = await fetch(storage.publicUrl(`u/${run}-ok`), { method: 'HEAD' })
  report('upload-not-public', response.status === 404, response.status)
})

await step('cleanup-own-objects', async () => {
  for (const key of written.uploads) await storage.delete('uploads', key)
  for (const key of written.images) await storage.delete('images', key)
  report('cleanup-own-objects', true)
})

process.exit(failed ? 1 : 0)
