#!/usr/bin/env node
// A throwaway S3-compatible store for trying image uploads in a browser without a Cloudflare
// account: the gateway the storage tests use, pinned by digest, on 127.0.0.1 only, with keys made
// for this run. It creates the two buckets, lets the development origin PUT to the uploads bucket
// (the same CORS rule R2 needs), and lets anyone read the images bucket. It prints the variables
// to give the app, waits, and removes the container on Ctrl-C. Nothing in CI needs it.
//
// usage: node scripts/local-storage.mjs [--origin http://localhost:3000]
//
// See docs/internal/uploads.md, "Trying uploads locally".
import { execFileSync } from 'node:child_process'
import { createHash, randomBytes } from 'node:crypto'
import { createRequire } from 'node:module'

const IMAGE =
  'versity/versitygw:v1.12.0@sha256:6c597c8e9f7aa4ea25ebc1c414349949d1b385a08eac84705e1ec2a876bb8158'
const PORT = 7070
const UPLOADS = 'hux-uploads'
const IMAGES = 'hux-images'
const LOOPBACK_HOSTS = new Set(['127.0.0.1', 'localhost', '[::1]'])

function fail(message) {
  console.error(`local-storage: ${message}`)
  process.exit(1)
}

function isLoopback(address) {
  try {
    return LOOPBACK_HOSTS.has(new URL(address).hostname)
  } catch {
    return false
  }
}

// An endpoint already in the environment must be a local one: this script never points the app,
// or itself, at a real bucket.
if (process.env.R2_ENDPOINT && !isLoopback(process.env.R2_ENDPOINT)) {
  fail('R2_ENDPOINT is set to a host that is not this machine. Unset it and run again.')
}

const originFlag = process.argv.indexOf('--origin')
const origin = originFlag >= 0 ? process.argv[originFlag + 1] : 'http://localhost:3000'
if (!origin || !isLoopback(origin)) fail('--origin must be an address on this machine.')

const { AwsClient } = createRequire(new URL('../packages/trpc/package.json', import.meta.url))(
  'aws4fetch',
)

const accessKeyId = `local${randomBytes(8).toString('hex')}`
const secretAccessKey = randomBytes(24).toString('hex')
const name = `hux-local-storage-${randomBytes(3).toString('hex')}`

const docker = (...args) => execFileSync('docker', args, { encoding: 'utf8' }).trim()

docker(
  'run',
  '-d',
  '--rm',
  '--name',
  name,
  '-p',
  `127.0.0.1::${PORT}`,
  '-e',
  'VGW_REGION=auto',
  '-e',
  `ROOT_ACCESS_KEY_ID=${accessKeyId}`,
  '-e',
  `ROOT_SECRET_ACCESS_KEY=${secretAccessKey}`,
  '--tmpfs',
  '/data',
  IMAGE,
  'posix',
  '/data',
)

const stop = () => {
  try {
    docker('rm', '-f', name)
  } catch {
    // already gone
  }
}
process.on('SIGINT', () => {
  stop()
  process.exit(0)
})
process.on('SIGTERM', () => {
  stop()
  process.exit(0)
})

try {
  const port = docker('port', name, String(PORT)).split('\n')[0].split(':').pop()
  const endpoint = `http://127.0.0.1:${port}`
  const aws = new AwsClient({ accessKeyId, secretAccessKey, region: 'auto', service: 's3' })

  for (let attempt = 0; ; attempt += 1) {
    try {
      await fetch(endpoint)
      break
    } catch {
      if (attempt > 50) throw new Error('The gateway did not start.')
      await new Promise((resolve) => setTimeout(resolve, 200))
    }
  }

  const ok = async (label, response) => {
    if (response.ok) return
    throw new Error(`${label}: ${response.status} ${(await response.text()).slice(0, 200)}`)
  }

  const location =
    '<CreateBucketConfiguration><LocationConstraint>auto</LocationConstraint></CreateBucketConfiguration>'
  for (const bucket of [UPLOADS, IMAGES]) {
    await ok(
      `create ${bucket}`,
      await aws.fetch(`${endpoint}/${bucket}`, { method: 'PUT', body: location }),
    )
  }

  // The rule docs/internal/uploads.md gives for R2, with the development origin.
  const cors = `<CORSConfiguration><CORSRule><AllowedOrigin>${origin}</AllowedOrigin><AllowedMethod>PUT</AllowedMethod><AllowedHeader>content-type</AllowedHeader><MaxAgeSeconds>3000</MaxAgeSeconds></CORSRule></CORSConfiguration>`
  await ok(
    'set the CORS rule',
    await aws.fetch(`${endpoint}/${UPLOADS}?cors`, {
      method: 'PUT',
      body: cors,
      headers: {
        'content-md5': createHash('md5').update(cors).digest('base64'),
        'content-type': 'application/xml',
      },
    }),
  )

  const policy = JSON.stringify({
    Version: '2012-10-17',
    Statement: [
      {
        Effect: 'Allow',
        Principal: '*',
        Action: ['s3:GetObject'],
        Resource: [`arn:aws:s3:::${IMAGES}/*`],
      },
    ],
  })
  await ok(
    'make the images public',
    await aws.fetch(`${endpoint}/${IMAGES}?policy`, {
      method: 'PUT',
      body: policy,
      headers: { 'content-type': 'application/json' },
    }),
  )

  console.log(`Local storage is running (container ${name}). Give the app these, then restart it:

R2_ENDPOINT=${endpoint}
R2_ACCOUNT_ID=local
R2_ACCESS_KEY_ID=${accessKeyId}
R2_SECRET_ACCESS_KEY=${secretAccessKey}
R2_UPLOADS_BUCKET=${UPLOADS}
R2_IMAGES_BUCKET=${IMAGES}
IMAGES_BASE_URL=${endpoint}/${IMAGES}

The keys are made for this run and die with it. Ctrl-C removes the container and everything in it.`)
  // An await on a promise nothing settles would let Node exit with the container still running.
  // A timer keeps the process alive until Ctrl-C, which removes the container.
  setInterval(() => undefined, 60_000)
} catch (error) {
  stop()
  fail(error instanceof Error ? error.message : String(error))
}
