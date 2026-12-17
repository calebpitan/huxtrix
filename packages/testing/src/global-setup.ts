import { fileURLToPath } from 'node:url'

import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql'

import { drizzle } from 'drizzle-orm/postgres-js'
import { migrate } from 'drizzle-orm/postgres-js/migrator'
import postgres from 'postgres'
import { getContainerRuntimeClient } from 'testcontainers'
import type { TestProject } from 'vitest/node'

import {
  type HuxPostgres,
  POSTGRES_IDLE_IN_TRANSACTION_TIMEOUT_MS,
  POSTGRES_LOCK_TIMEOUT_MS,
  postgresUrl,
} from './provided'
import { snapshotSeedRows } from './seed'

/**
 * The one place the Postgres image is named. When it changes, check that the image still keeps its
 * data in `DATA_DIRECTORY`: the tmpfs mount below names that path, and a mount on the wrong path
 * leaves the suite running on disk, several times slower.
 */
export const POSTGRES_IMAGE = 'postgres:17-alpine'
const DATA_DIRECTORY = '/var/lib/postgresql/data'

const MIGRATIONS_FOLDER = fileURLToPath(new URL('../../../drizzle', import.meta.url))
const ADMIN_DATABASE = 'hux_admin'
const TEMPLATE_DATABASE = 'hux_template'
const LOOPBACK = '127.0.0.1'

/**
 * Publishes Postgres on the loopback address only. The library has no option for the host address,
 * so the binding it would make (every interface, port chosen by Docker) is replaced before the
 * container is created.
 */
class LoopbackPostgreSqlContainer extends PostgreSqlContainer {
  override async start(): Promise<StartedPostgreSqlContainer> {
    // 5432 is the only port the Postgres container exposes.
    this.hostConfig.PortBindings = { '5432/tcp': [{ HostIp: LOOPBACK, HostPort: '0' }] }
    return super.start()
  }
}

class DockerUnavailableError extends Error {
  override name = 'DockerUnavailableError'
}

async function assertDockerIsRunning(): Promise<string> {
  try {
    const client = await getContainerRuntimeClient()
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

async function createTemplate(target: HuxPostgres) {
  const admin = postgres(postgresUrl(target, target.adminDatabase), {
    max: 1,
    onnotice: () => undefined,
  })
  try {
    await admin.unsafe(`CREATE DATABASE "${target.template}"`)
  } finally {
    await admin.end()
  }

  const template = postgres(postgresUrl(target, target.template), {
    max: 1,
    onnotice: () => undefined,
  })
  try {
    await migrate(drizzle(template), {
      migrationsFolder: MIGRATIONS_FOLDER,
      migrationsSchema: 'public',
    })
    await snapshotSeedRows(template)
  } finally {
    // A database is copied only while nothing is connected to it.
    await template.end()
  }
}

/**
 * Starts one Postgres container for this Vitest process, applies the migrations in `./drizzle` to
 * a template database, and hands the address to the test workers. The container is stopped on
 * teardown, and the Testcontainers reaper removes it if the process dies first.
 */
export default async function setup(project: TestProject) {
  const runtimeHost = await assertDockerIsRunning()
  const local = runtimeHost === 'localhost' || runtimeHost === LOOPBACK

  const builder = local
    ? new LoopbackPostgreSqlContainer(POSTGRES_IMAGE)
    : new PostgreSqlContainer(POSTGRES_IMAGE)
  const container = await builder
    .withDatabase(ADMIN_DATABASE)
    .withTmpFs({ [DATA_DIRECTORY]: 'rw' })
    .withCommand([
      'postgres',
      '-c',
      'fsync=off',
      '-c',
      'synchronous_commit=off',
      '-c',
      'full_page_writes=off',
      '-c',
      'max_connections=300',
      // Backstops: no lock wait and no idle transaction outlives a test run (see provided.ts).
      '-c',
      `lock_timeout=${POSTGRES_LOCK_TIMEOUT_MS}`,
      '-c',
      `idle_in_transaction_session_timeout=${POSTGRES_IDLE_IN_TRANSACTION_TIMEOUT_MS}`,
    ])
    .start()

  try {
    const target: HuxPostgres = {
      host: local ? LOOPBACK : container.getHost(),
      port: container.getPort(),
      user: container.getUsername(),
      password: container.getPassword(),
      adminDatabase: ADMIN_DATABASE,
      template: TEMPLATE_DATABASE,
    }
    await createTemplate(target)
    project.provide('huxPostgres', target)
  } catch (error) {
    await container.stop()
    throw error
  }

  return async () => {
    await container.stop()
  }
}
