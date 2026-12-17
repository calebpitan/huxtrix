import { getContainerRuntimeClient } from 'testcontainers'

/** The address every container this harness starts is published on, when the engine is local. */
export const LOOPBACK = '127.0.0.1'

export class DockerUnavailableError extends Error {
  override name = 'DockerUnavailableError'
}

interface ContainerRuntime {
  info: { containerRuntime: { host: string } }
}

/**
 * Resolves to the host the Docker engine publishes ports on, or fails with a
 * `DockerUnavailableError` that says what to do. Every container the tests start (Postgres in the
 * global setup, the S3 gateway in `s3.ts`) checks this first, so the message is the same.
 *
 * @param connect How to reach the engine. Tests pass one that fails, to pin the message.
 */
export async function assertDockerIsRunning(
  connect: () => Promise<ContainerRuntime> = getContainerRuntimeClient,
): Promise<string> {
  try {
    const client = await connect()
    return client.info.containerRuntime.host
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error)
    const failure = new DockerUnavailableError(
      [
        'The backend tests need Docker, and no Docker engine could be reached.',
        'Start Docker Desktop (or OrbStack, or `colima start`) and run the tests again.',
        'With colima or a remote engine, set DOCKER_HOST to its socket.',
        'Tests that need no database run without Docker: `yarn workspace @hux/www test --project dom`.',
        `Cause: ${reason}`,
      ].join('\n'),
    )
    // The stack would only point into this file. The message says what to do.
    failure.stack = `${failure.name}: ${failure.message}`
    throw failure
  }
}

/** True when the engine's published ports are on this machine, so loopback reaches them. */
export function isLocalEngine(runtimeHost: string): boolean {
  return runtimeHost === 'localhost' || runtimeHost === LOOPBACK
}
