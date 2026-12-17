import { randomBytes } from 'node:crypto'

import { GenericContainer, type StartedTestContainer } from 'testcontainers'

import { LOOPBACK, assertDockerIsRunning, isLocalEngine } from './docker'

/**
 * The one place the S3-compatible test server is named: Versity's S3 gateway on a POSIX backend,
 * pinned by version and digest. MinIO's images are no longer published on Docker Hub. The gateway
 * checks SigV4 signatures, signed headers, and expiry, which the storage tests rely on.
 */
export const S3_IMAGE =
  'versity/versitygw:v1.12.0@sha256:6c597c8e9f7aa4ea25ebc1c414349949d1b385a08eac84705e1ec2a876bb8158'

const S3_PORT = 7070
const DATA_DIRECTORY = '/data'

/** Where a started gateway listens, and the root credentials it accepts. */
export interface S3Target {
  /** `http://127.0.0.1:<port>`, path-style: buckets are the first path segment */
  endpoint: string
  /** The gateway's region. It refuses requests signed for another one. */
  region: string
  accessKeyId: string
  secretAccessKey: string
}

export interface StartedS3 extends S3Target {
  stop: () => Promise<void>
}

/** Publishes the gateway on the loopback address only, as the Postgres container is. */
class LoopbackContainer extends GenericContainer {
  override async start(): Promise<StartedTestContainer> {
    this.hostConfig.PortBindings = { [`${S3_PORT}/tcp`]: [{ HostIp: LOOPBACK, HostPort: '0' }] }
    return super.start()
  }
}

/**
 * Starts an S3-compatible gateway for one test file, with fresh random credentials and its data on
 * tmpfs. Buckets are created by the test. Stop it in `afterAll`; the Testcontainers reaper removes
 * it if the process dies first. Fails with `DockerUnavailableError` when no engine answers.
 */
export async function startS3Container(): Promise<StartedS3> {
  const runtimeHost = await assertDockerIsRunning()
  const local = isLocalEngine(runtimeHost)

  const accessKeyId = `test${randomBytes(8).toString('hex')}`
  const secretAccessKey = randomBytes(24).toString('hex')
  const region = 'us-east-1'

  const builder = local ? new LoopbackContainer(S3_IMAGE) : new GenericContainer(S3_IMAGE)
  const container = await builder
    .withExposedPorts(S3_PORT)
    .withEnvironment({ ROOT_ACCESS_KEY_ID: accessKeyId, ROOT_SECRET_ACCESS_KEY: secretAccessKey })
    .withTmpFs({ [DATA_DIRECTORY]: 'rw' })
    .withCommand(['posix', DATA_DIRECTORY])
    .start()

  const host = local ? LOOPBACK : container.getHost()
  return {
    endpoint: `http://${host}:${container.getMappedPort(S3_PORT)}`,
    region,
    accessKeyId,
    secretAccessKey,
    stop: async () => {
      await container.stop()
    },
  }
}
