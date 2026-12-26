import { describe, expect, test } from 'vitest'

import { DockerUnavailableError, assertDockerIsRunning, isLocalEngine } from './docker'

// The engine is never stopped for this: the check takes the connection as a parameter, and both
// the Postgres setup and the S3 container go through it, so one message covers both.

describe('assertDockerIsRunning', () => {
  test('without an engine, fails with the message that says what to do', async () => {
    const refused = () => Promise.reject(new Error('connect ENOENT /var/run/docker.sock'))

    const failure = await assertDockerIsRunning(refused).catch((error: unknown) => error)

    expect(failure).toBeInstanceOf(DockerUnavailableError)
    expect(String((failure as Error).message)).toBe(
      [
        'The backend tests need Docker, and no Docker engine could be reached.',
        'Start Docker Desktop (or OrbStack, or `colima start`) and run the tests again.',
        'With colima or a remote engine, set DOCKER_HOST to its socket.',
        'Tests that need no database run without Docker: `yarn workspace @hux/www test --project dom`.',
        'Cause: connect ENOENT /var/run/docker.sock',
      ].join('\n'),
    )
    expect((failure as Error).stack).toBe(`DockerUnavailableError: ${(failure as Error).message}`)
  })

  test('with an engine, resolves to the host its ports are published on', async () => {
    const engine = () => Promise.resolve({ info: { containerRuntime: { host: 'localhost' } } })
    expect(await assertDockerIsRunning(engine)).toBe('localhost')
  })

  test('treats localhost and 127.0.0.1 as local', () => {
    expect(isLocalEngine('localhost')).toBe(true)
    expect(isLocalEngine('127.0.0.1')).toBe(true)
    expect(isLocalEngine('docker.example.test')).toBe(false)
  })
})
