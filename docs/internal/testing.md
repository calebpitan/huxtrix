# Testing

## Purpose

Vitest runs the tests for the packages and the web app. Backend tests run against a real Postgres in
a container, with the repository's migrations applied, and never against a mock or the development
database. Several checkouts (git worktrees) on one machine can run the tests at the same moment
without sharing a port, a container, or a database.

## Implementation

### Running the tests

From the repository root, with the Node in `.nvmrc`:

```sh
yarn test                                       # every workspace, through turbo
yarn workspace @hux/trpc test                   # one workspace
yarn workspace @hux/trpc test src/server        # files whose path contains src/server
yarn workspace @hux/www test --project dom      # only the jsdom project, which needs no Docker
cd packages/trpc && yarn run -T vitest          # watch mode
```

`yarn test` runs `turbo run test --continue`. Every workspace's failures are shown, and the command
exits non-zero if any test failed. The `test` task is never cached (`turbo.json`), so a run never
replays another worktree's result.

Turbo passes a task only the variables `turbo.json` names (`globalEnv`, and `passThroughEnv` on the
`test` task), so `SOME_FLAG=1 yarn test` does not reach the tests. Run the workspace's script
instead, `SOME_FLAG=1 yarn workspace @hux/trpc test`, which does not go through turbo. `LOG_LEVEL`
is in `globalEnv` and works either way.

Backend tests need a running Docker engine: Docker Desktop, OrbStack, or colima. The first run pulls
`postgres:17-alpine` and `testcontainers/ryuk`, and the storage tests pull the S3 gateway image.
Nothing else has to be started by hand. When no engine can be reached, the run stops with a
`DockerUnavailableError` that says so.

### Where tests live

- Test files sit next to the code they test, named `*.test.ts`. In `apps/www`, a test that renders
  is named `*.test.tsx`.
- Helpers for one workspace's tests go in that workspace's `test/` folder, outside `src`.
- The package builds use `tsconfig.build.json`, which leaves test files out of `dist`. The barrels
  (`yarn brl`) skip `*.test.ts`, `testing/` folders, and `internal/` folders. `tsconfig.json`
  includes the tests, so `yarn typecheck` and `yarn lint` cover them.

| Workspace         | Config                                  | Projects                                                                             |
| ----------------- | --------------------------------------- | ------------------------------------------------------------------------------------ |
| `@hux/testing`    | `packages/testing/vitest.config.ts`     | one, node, with the database                                                         |
| `@hux/logger`     | `packages/logger/vitest.config.ts`      | one, node, no database                                                               |
| `@hux/auth`       | `packages/auth/vitest.config.mts`       | one, node, with the database                                                         |
| `@hux/datasource` | `packages/datasource/vitest.config.mts` | one, node, with the database                                                         |
| `@hux/trpc`       | `packages/trpc/vitest.config.mts`       | one, node, with the database                                                         |
| `@hux/www`        | `apps/www/vitest.config.ts`             | `node` (`*.test.ts`, with the database) and `dom` (`*.test.tsx`, jsdom, no database) |

Each config calls `defineHuxProject` from `@hux/testing/vitest`. It gives every project:

- the `@hux/source` resolve condition;
- empty modules for `server-only` and `client-only`;
- the automatic JSX runtime;
- `LOG_LEVEL=fatal`, unless `LOG_LEVEL` is set where the tests are run;
- the guard `DATABASE_URL`;
- the container `globalSetup` when `database: true`.

`@hux/auth`'s tests call `initAuth`'s own handlers, so its config adds two things with
`mergeConfig`. `next-auth` imports `next/server` with no extension, which only Next's bundler
resolves. The config inlines `next-auth` (`server.deps.inline`), so that Vite resolves its imports,
and aliases `next/server`, `next/headers` and `next/navigation` to their `.js` files.

### How the database is started

`packages/testing/src/global-setup.ts` runs once per Vitest process that has a project with the
database:

1. It checks that a Docker engine answers, and stops with `DockerUnavailableError` if none does.
2. It starts `POSTGRES_IMAGE` (`postgres:17-alpine`, set in that file only) through
   `@testcontainers/postgresql`. The data directory is on tmpfs, `fsync` and `synchronous_commit`
   are off, and `max_connections` is 300. Docker picks the host port and the container name. On a
   local engine the port is published on `127.0.0.1` only.
3. It creates `hux_template` and applies `./drizzle` with drizzle-orm's migrator. Migrations go in
   `public.__drizzle_migrations`, as `drizzle.config.ts` sets. `snapshotSeedRows()` (`src/seed.ts`)
   then copies every `public` table that holds rows (the rows a migration seeded, such as the seven
   spaces) into the schema `hux_seed`. It names no table.
4. It hands the address to the workers with `provide('huxPostgres', ...)`, and stops the container
   on teardown. Testcontainers' reaper removes the container if the process dies first. The reaper
   container itself stays for about 10 seconds after the run and then exits, so `docker ps` shows it
   briefly.

A full `yarn test` starts one container per workspace with database tests, four today. Each test
file then gets its own database, `hux_test_<random>`, copied from the template by
`createTestDatabase()` in `packages/testing/src/database.ts`.

Measured on a development laptop with the image cached:

| Step                                | Time                                    |
| ----------------------------------- | --------------------------------------- |
| Container start                     | 1.2 to 2.5 s (about 6 s the first time) |
| Migrations                          | about 90 ms                             |
| Copy of the template, per test file | 35 to 50 ms                             |
| Rollback, per test                  | about 1 ms                              |
| Truncate, per test                  | about 10 ms                             |
| Full `yarn test`                    | about 10 s                              |

### Object storage in tests

Procedure and request tests get an in-memory storage: `createTestCaller` and `fetchTRPC` build the
runtime with a fresh `createMemoryStorage()` from `@hux/trpc/testing` unless the test passes
`storage`. Pass one to look inside it afterwards (`keys(bucket)`), to put an object in place
(`seed`), to make the next calls of one operation fail as an outage would (`failNext`), or to send
the browser's PUT to a signed URL (`putSigned`, which answers 200 or 403).

The memory storage and the R2 storage run one shared suite, `describeStorageContract` in
`packages/trpc/src/services/storage/storage.contract.ts`: a signed upload binds the content type,
the byte size, and expiry; a refused upload stores nothing; reads are capped; missing objects head
and read as `null`. A rule the upload flow relies on goes in that suite, so the fake cannot drift
from R2.

`r2.test.ts` runs the suite against an S3-compatible server in a container, started with
`startS3Container()` from `@hux/testing/s3`. It is Versity's S3 gateway (`S3_IMAGE`, pinned by
version and digest in that file only), on tmpfs, with random root credentials, published on
`127.0.0.1`. It checks SigV4 signatures, signed headers, and expiry as R2 does. The container starts
once for the file, in about 1 to 2 s with the image cached. Its `beforeAll` has a 120 s timeout for
the first pull. MinIO is not used: its images are no longer published on Docker Hub.

`assertDockerIsRunning` in `packages/testing/src/docker.ts` is shared by the Postgres setup and the
S3 container, so both fail with the same message. `docker.test.ts` pins that message with a
connection that fails, so the test needs no stopped engine and is deterministic everywhere.

`*.contract.ts` files hold shared suites, not tests: Vitest does not collect them, the build leaves
them out, and the barrels do not export them.

### The two isolation modes

Each workspace's `test/database.ts` builds a `test` with `createDatabaseTest`, bound to the real
client:

```ts
export const test = createDatabaseTest({
  open: (url) => datasource(url),
  close: (db) => db.$client.end(),
})
```

A test asks for a fixture by name, and only the fixtures it names are set up.

| Fixture    | Scope | What it is                                                                                                                                           | Use it for                                                                                                                                                    |
| ---------- | ----- | ---------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `database` | file  | `{ db, handle }`: the root handle on the file's database, and its name, URL, `truncate()`, and `drop()`                                              | reading from a second connection, or truncating by hand                                                                                                       |
| `tx`       | test  | a transaction that is rolled back after the test                                                                                                     | repositories, use cases, and procedures that take a session and do not open their own transaction. A nested `tx.transaction()` becomes a savepoint and works. |
| `db`       | test  | the root handle (`Database`). Writes commit. After the test every table except the migrations journal is truncated, and the seeded rows are put back | code that commits or opens its own transaction: the route handler, concurrent saves, publish                                                                  |

Seeded rows. The migrations seed rows (the seven spaces and the ten starter tags), so every test
database starts with them. In rollback mode they are always there. In commit mode, `truncate()`
empties the tables and puts the seeded rows back from `hux_seed`, in one transaction. After a
commit-mode test the database holds what the migrations seeded, and nothing else. A test that
changes a seeded row in commit mode finds it restored in the next test.

The restore inserts with `session_replication_role = replica`, so foreign keys between seeded tables
do not depend on insert order. Setting it needs a superuser. The container's user is one; if the
harness is ever pointed at a user that is not, `truncate()` fails with a `SeedRestoreError` that
says so.

Rules for commit mode:

- Do not mark a test in a commit-mode file `test.concurrent`. The truncate runs between tests.
- Concurrency inside one test, such as `Promise.all` of two saves, is fine.
- Files never share a database, so files run in parallel safely.

A failed statement in rollback mode: after a statement fails inside a transaction, a unique
violation for example, Postgres refuses every later statement in that transaction with
`current transaction is aborted` (drizzle reports it as `Failed query: ...`, with the Postgres error
as `cause`). In a `tx` test, the assertions after the failure would then fail too. Either:

- use commit mode (`db`), where each statement runs in its own transaction, or
- wrap the call that fails in `tx.transaction(async (sp) => ...)`. Drizzle makes that a savepoint,
  rolls back to it when the call throws, and `tx` stays usable:

```ts
await expect(tx.transaction((sp) => insertUser(sp, { username: 'ada' }))).rejects.toThrow()
expect(await new UserRepository(tx).existsByUsername('ada')).toBe(true)
```

Code under test that catches the error itself and carries on inside the same transaction cannot be
tested in rollback mode. Use commit mode.

`withRollback(db, run)` from `@hux/testing/database` is the rollback mode as a plain function.

### Rows

`@hux/datasource/testing` has plain functions with no Vitest import. They work on either handle.

- `insertUser(db, overrides)` inserts a `users` row and returns it as stored. Every column can be
  set. The defaults derive from a fresh ULID, so they are unique within a database:
  - the id;
  - the email `user-<id>@example.test`;
  - the username `user_<id>`.

  Pass `username: null` for a user without one. Set the timestamps when an assertion depends on
  them.

- `insertAccount(db, userId, overrides)` inserts a Google OIDC `accounts` row for that user.
- `insertSpace(db, overrides)` inserts one more `spaces` row. The slug `space-<id>` and the name
  `Space <id>` derive from a fresh ULID, so they never collide with a seeded space. A test that only
  needs a space can use a seeded one instead, such as `tech`.
- `insertTag(db, overrides)` inserts a `tags` row with the slug `tag-<id>` and `name` equal to the
  slug. Seeded tags (`git`, `vscode`, ...) are already there; choose slugs that do not start with a
  seeded slug when a test counts prefix matches.
- `insertSpaces(db, rows)` and `insertTags(db, rows)` insert many rows in one statement, with the
  same defaults. `rows` is a count, or one `overrides` object per row. Use them instead of a loop of
  single inserts: on a busy machine, 120 single inserts took more than the 5 s test timeout.
- `insertDraft(db, authorId, overrides)` inserts an empty article draft at revision 1 for that
  author, with a fresh id.
- `insertPost(db, authorId, overrides)` inserts a published short post with the body `Hello` and a
  fresh `draftId`.
- `insertArticle(db, authorId, spaceId, overrides)` inserts a published article in that space, with
  a title and a unique slug.
- `insertAsset(db, ownerId, overrides)` inserts a pending PNG with no key, attached to nothing. For
  a ready asset pass `status: 'ready'`, a `key`, `width`, and `height`; for a refused one pass
  `status: 'refused'` and a `refusalReason`, or the checks refuse it.

Insert many rows in one statement, a multi-row insert or `generate_series`, never one at a time in a
loop.

To read a row back with raw SQL:

```ts
import { sql } from '@hux/datasource'

const [row] = await db.execute<{ username: string }>(
  sql`SELECT username FROM users WHERE id = ${id}`,
)
```

### A repository test

```ts
import { test } from '../../test/database'
import { insertUser } from '../testing'
import { UserRepository } from './user'

test('finds a taken username', async ({ tx }) => {
  await insertUser(tx, { username: 'ada' })
  expect(await new UserRepository(tx).existsByUsername('ada')).toBe(true)
})
```

See `packages/datasource/src/repositories/user.test.ts`.

### A procedure test

`createTestCaller({ db, session })` from `@hux/trpc/testing` builds the runtime with `db` as the
database and an `auth()` that returns `session`. It then goes through the real `createTRPCContext`,
so `protectedProcedure` runs as it does in production. `db` may be the commit-mode `db` or the
rollback `tx`: on `db` each mutation runs in its own transaction, as in production; on `tx` it runs
in a savepoint inside the test's transaction. `session: null` is a signed-out caller, and
`testSession(user)` is a signed-in one. `testAuth(session)` returns the `auth` function alone.

To call a router of the test's own procedures, build the context with `createTestContext` and pass
it to `createCallerFactory(router)`. `updateProfileInput(firstName)` builds the input of
`user.updateProfile` in one place. The procedure changes the caller's own record: the user comes
from the session, not from the input. `draftSave(id, overrides)` builds a `draft.save` input: base
revision 0, a new save id, and no changes, unless `overrides` says otherwise.

```ts
test('updates the profile', async ({ tx }) => {
  const user = await insertUser(tx)
  const { caller, dispose } = await createTestCaller({ db: tx, session: testSession(user) })
  onTestFinished(dispose)
  await caller.user.updateProfile(updateProfileInput('Ada'))
})
```

See `packages/trpc/src/server/trpc.test.ts`, and `packages/trpc/src/server/transaction.test.ts` for
a test router.

The asset tests share [`packages/trpc/test/assets.ts`](../../packages/trpc/test/assets.ts):
`authorWithDraft`, `assetCaller` (a caller with a memory store, disposed when the test ends),
`upload` (`createUpload`, then the browser's signed PUT), `insertAssetRows` (many rows in one
statement), `reasonOf` (a failed call's reason), and `untilAnotherSessionWaits` for the races, which
run in commit mode. Pass a wrapped memory store to make something happen between two steps of a
confirm, as `confirm.test.ts` does for a row deleted between the image write and the commit.

### Reading what was logged

`captureLogs(log)` from `@hux/testing/logs` spies on the `debug`, `info`, `warn` and `error` of the
logger it is given, and on console writes, which it swallows, until the test ends. Pass
`getLogger()` from `@hux/logger`; the helper takes the logger as an argument so that `@hux/testing`
depends on no `@hux/*` package, and `@hux/logger` can test itself through it. `levels` holds the
four logger spies, `console` the three console spies (`error`, `warn`, `log`), `count()` the number
of calls and writes, and `text()` every argument of every call, inspected with hidden fields shown,
so a test can check that a marker it sent appears nowhere. See
`packages/trpc/src/server/leak.test.ts`, `packages/auth/src/auth.test.ts` and
`apps/www/src/lib/actions/auth.test.ts`.

Code that logs inside `withLogContext` writes through a child logger, which the spies on
`getLogger()` do not see. Make the child the same logger first, as the action test does:
`vi.spyOn(log, 'child').mockReturnValue(log)`.

### A request test

`@hux/trpc/testing` builds standard `Request` objects in the wire format of `httpBatchLink`, the
link the app's client uses:

- `trpcQueryRequest(path, input)` is one query over GET, sent the way the client sends it (a batch
  of one).
- `trpcBatchRequest(calls, { method })` is several calls. POST is the default, as for mutations. GET
  is for queries.

`readTRPCResponse(response)` returns:

- `status` and `headers`;
- `text`, the body exactly as sent;
- `results`, one entry per call, decoded with superjson: `{ ok: true, data }` or
  `{ ok: false, error: { code, message, httpStatus, path } }`.

There are two ways to send the request.

- **`fetchTRPC(request, { db, session, router })`** handles it with `createTRPCFetchHandler`, the
  handler the route uses, built for that one request. `router` defaults to `appRouter`. Use the
  commit-mode `db`: each mutation opens its own transaction, which must see the rows the test wrote.
  To send several requests through one handler, call `createTRPCFetchHandler` directly. See
  `packages/trpc/src/testing/http.test.ts` and `packages/trpc/src/server/transaction.test.ts`.
- **The route itself.** In `apps/www`, mock the two modules the route reads, wrap the request in a
  `NextRequest`, and call `GET` or `POST`:

```ts
const state = vi.hoisted(() => ({ database: undefined as Database | undefined, session: null as TRPCSession | null }))
vi.mock('@/lib/datasource', () => ({ get database() { return state.database } }))
vi.mock('@/lib/auth/server', () => ({ auth: () => Promise.resolve(state.session) }))

test('...', async ({ db }) => {
  state.database = db
  const response = await readTRPCResponse(await POST(new NextRequest(trpcBatchRequest([...]))))
})
```

See `apps/www/src/app/api/trpc/[trpc]/route.test.ts`. It must be commit mode, because each mutation
opens its own transaction, which would not see rows written inside a rollback `tx`. The route builds
its handler on the first request, so a static import reads nothing from the mocks; the handler then
keeps the first `state.database` it saw, which is the same handle for every test in the file.

### The app's config module

`apps/www/src/lib/config/server.ts` parses `process.env` when it is imported. `@/lib/datasource` and
`@/lib/auth/server` import it.

Inside a test, `DATABASE_URL` is the guard value `postgres://hux-test-guard.invalid:1/never`, and
`SERVER_EMAIL_ADDRESS` is unset. So:

- **Mock what imports it**, as the route test does with `@/lib/datasource` and `@/lib/auth/server`.
  This is the usual way, and the config module is then never loaded.
- **When the code under test needs the config itself**, set the variables before importing it:
  `vi.stubEnv('SERVER_EMAIL_ADDRESS', 'test@example.test')`, and
  `vi.stubEnv('DATABASE_URL', database.handle.url)` if it must reach this file's database. Then load
  the module with `await import(...)`. A static import runs before the test body.

  Use `vi.mock('@/lib/config/server', () => ({ config: { ... } }))` when only a few values matter.

- **If a test imports it by accident**, it fails: zod rejects the missing `SERVER_EMAIL_ADDRESS`, or
  a query fails to resolve the `.invalid` host. It cannot reach the development database.

### Values held for one render

React's `cache` memoises only inside a Server Component render, under the `react-server` condition.
In a test it is a pass-through, so a test cannot see that `getSession` or `getServerTRPC` is read
once per render. `apps/www/src/lib/request-cache.test.ts` mocks `cache` with a stand-in that
memoises until the test starts a new render, and checks both: one read per render, a new one for the
next. Removing `cache` from either module fails it. The stand-in is `renderCache()` in
`apps/www/test/render-cache.ts`; `apps/www/src/app/create/draft-route.cache.test.ts` uses it too, to
check that one render of `/create/<id>` (the page, its metadata and both slots) calls `draft.get`
once.

### Server routes and Next's interrupts

`apps/www/src/app/create/draft-route.test.ts` runs a route's reads against the real router and the
test database. It mocks `@/lib/datasource` and `@/lib/auth/server` to hand the in-process caller the
file's database and the session the test picks, and `@/lib/trpc/server` to keep one request object
per test (a test may set a stand-in whose call rejects, for a failure the database cannot make).
`notFound()`, `unauthorized()` and `redirect()` need Next's runtime, so the file replaces them with
functions that throw a recognisable error; like the real ones, nothing after the call runs. A route
file's own wiring (what it hands its client components) is tested by calling the async page and
reading the element's props, with the route module mocked: `draft-pages.test.tsx`.

Two test files must not share a name up to the extension (`x.test.ts` and `x.test.tsx`): TypeScript
keeps one of them, and lint cannot parse the other.

### Component and hook tests

The `dom` project runs `*.test.tsx` in jsdom with Testing Library. `test/setup-dom.ts` cleans up the
DOM after each test.

- **`next/navigation`.** Mock it per file with the helper in `apps/www/test/next-navigation.ts`:
  ```ts
  vi.mock('next/navigation', () => mockNextNavigation())
  setNavigation({ pathname: '/create', search: 'next=%2Fdrafts' })
  ```
  `usePathname` and `useSearchParams` follow `setNavigation`, the `router` methods are spies, and
  everything else comes from the real module. The state resets after each test. See
  `src/compositions/appbar/BottomBarItems.test.tsx`.
- **Styles and assets.** CSS imports load as empty modules. `*.svg` imports become a stub component,
  and `*.svg?url` a stub URL (`apps/www/test/stubs/`), matching the SVGR rules in `next.config.ts`.
- **Timers.** Use `vi.useFakeTimers()` instead of waiting, as `src/hooks/use-debounce.test.tsx`
  does. A timer that a component starts and never clears can fire after its test file has ended and
  jsdom is gone. React then throws `ReferenceError: window is not defined`, and Vitest lists it
  under "Unhandled Errors" and fails the run with every test passed, on some runs only. Clear the
  timer in the effect's cleanup. `src/compositions/editor/editor-code-block.test.tsx` holds the code
  block's Copy button to that by counting the timers still pending (`vi.getTimerCount()`).
- **tRPC and React Query.** `createTestTRPC()` from `apps/www/test/trpc.tsx` returns a `wrapper`
  that renders under `QueryClientProvider` and `TRPCProvider` from `@hux/trpc/react`, as the app
  does, with a client whose only link hands each call to the test. Nothing reaches a network.
  `calls` lists every call in order, and `callsTo(path)` those to one procedure. Each call has
  `input`, `resolve(data)`, and `reject(message)`, so the test answers calls in any order, which is
  how a race between two requests is tested. Queries do not retry, so a rejected call fails at once.
  ```tsx
  const trpc = createTestTRPC()
  const { result } = renderHook(() => useSpaces(), { wrapper: trpc.wrapper })
  await waitFor(() => expect(trpc.callsTo('space.list')).toHaveLength(1))
  act(() => trpc.callsTo('space.list')[0]?.resolve(rows))
  ```
  See `src/app/create/publish/use-suggested-tags.test.tsx` and
  `src/compositions/editor/use-spaces.test.tsx`. A component test may instead mock the hook it
  reads.
- **The draft.** `EditorTestProvider` from `apps/www/test/editor.tsx` is the real
  `TextEditorProvider` with one `DraftScope` (draft id `null`, or the `draftId` prop). The `draft`
  prop, applied over the default draft, is the scope's `initial` copy (`draftCopy(draft)`), so the
  first render already holds it and Saved starts on. It renders the draft as JSON;
  `readDraft(screen.getByTestId('draft'))` reads it back. `apps/www/test/spaces.ts` holds the seven
  spaces as `space.list` sends them.
- **Layout APIs.** `test/setup-dom.ts` stubs `ResizeObserver` and `scrollIntoView`, which jsdom
  lacks and cmdk and Radix call.

### Why the development database cannot be reached

- The harness gets its connection string only from the container (`inject('huxPostgres')`). No
  harness module reads `DATABASE_URL`, and Vitest does not load `.env*` files into `process.env`.
- `defineHuxProject` sets `DATABASE_URL` in every worker to a guard URL on the reserved `.invalid`
  domain, which never resolves. It replaces whatever the shell or turbo passed.
- `createTestDatabase()` refuses a database name without the `hux_test_` prefix, and any server
  other than the container this run started.
- `yarn test` was run with `DATABASE_URL` pointing at an unreachable address and passed, so nothing
  in the suite reads it.

### When a test times out

A test that times out fails with its own timeout, and the file goes on:

- **Before its fixture is ready.** A file's first database test pays for creating the file's
  database, and on a busy machine that can take longer than the test's 5 s. The test fails; `tx` and
  `db` are never handed to it, so its body never runs and leaves nothing behind.
- **While its transaction is being opened.** `tx` rolls the transaction back unused, and the body
  never runs.
- **In the middle of its body.** `tx` rolls back at the timeout, without waiting for Vitest's own
  teardown. A statement the body sends on `tx` afterwards is refused by postgres.js
  (`UNSAFE_TRANSACTION: The transaction has ended`); it never lands in another test's transaction.
  `db` truncates at the timeout, and once more if that deadlocks with the body.

The body of a timed-out test is not stopped: JavaScript cannot stop it. In rollback mode it can no
longer write. In commit mode it can: rows it writes after the timeout reach the file's later tests.
So when a commit-mode test times out, read the failures after it in the same file as possibly caused
by it, and fix the timeout first.

The timeout handling assumes tests are not retried: a retry gives the test a new signal. The server
limits below are what is left if that changes.

`packages/testing/src/timeout.test.ts` and `timeout-commit.test.ts` time tests out at each of these
moments on purpose (`test.fails` with a tiny timeout), so their order matters.

### The server's limits

The test container sets two limits, `POSTGRES_LOCK_TIMEOUT_MS` and
`POSTGRES_IDLE_IN_TRANSACTION_TIMEOUT_MS` in `packages/testing/src/provided.ts`, both 60 s:

- `lock_timeout`: no statement waits longer than that for a lock;
- `idle_in_transaction_session_timeout`: the server ends a session that sits idle inside a
  transaction for longer than that.

They are a backstop, so that no wait outlives a run even if the fixtures miss a case. The tests that
wait for a lock or keep a transaction idle on purpose are the race tests (`draft.race.test.ts` in
`@hux/datasource`, `routers/draft/race.test.ts` in `@hux/trpc`): they wait well under a second,
inside a 15 s test timeout. 60 s is four times the longest test timeout and far below CI's 20-minute
job limit. `timeout.test.ts` checks that a test database has both.

The upload tests (#75) hold a claim on an asset, but the claim is a lease in the row, not a database
lock. Their advisory and row locks last for the transaction of one call, and none of them makes a
second session wait on purpose.

The file's teardown drops the database with `FORCE` before it closes the client, so a statement
still queued on a connection cannot hold it.

### On a busy machine

- Run one workspace at a time, with fewer workers: `yarn run -T vitest run --maxWorkers=2` in the
  workspace, rather than `yarn test` at the root, which runs four workspaces at once.
- Rerun a file that timed out on its own before reading anything into the timeout.
- Do not raise a timeout to get a loaded run to pass.

A test does not assert on elapsed time: the same work takes many times longer on a busy machine. A
limit on work is proved by counting the work.

### Keeping test helpers out of the app

- `@hux/testing` is never built. `@hux/datasource/testing` and `@hux/trpc/testing` are built, but no
  barrel re-exports them, so Next bundles them only if app code imports them.
- In `apps/www`, `no-restricted-imports` forbids `@hux/testing`, `@hux/*/testing`, and `test/`
  outside `*.test.*` files.

### Logs

Tests default to `LOG_LEVEL=fatal`, so `@hux/logger` prints nothing. A level set where the tests run
wins: `LOG_LEVEL=debug yarn test`, or the same before a workspace's script, prints debug lines. To
assert on a log line, spy on the logger with `vi.spyOn`.

### Adding tests to a workspace that has none

Every package has tests now. For a new package:

1. **Dependencies.** Add `"@hux/testing": "workspace:^"` to `devDependencies` and run
   `yarn install`.
2. **Config.** Add `vitest.config.mts` (`vitest.config.ts` when the package is `"type": "module"`):

   ```ts
   import { defineHuxProject } from '@hux/testing/vitest'

   export default defineHuxProject({ database: false, include: ['src/**/*.test.ts'] })
   ```

   Set `database: true` when its tests need Postgres.

3. **Script.** Add `"test": "yarn p:test"` to `scripts`. The root `yarn test` picks it up through
   turbo.
4. **Database fixture**, only with `database: true`: add `test/database.ts`, the five lines in
   [The two isolation modes](#the-two-isolation-modes), and import `test` from it.
5. **Split the build from the typecheck**, as `packages/datasource` does:
   - `tsconfig.json` sets `"noEmit": true` and includes `["src", "test", "vitest.config.mts"]`, so
     `yarn typecheck` and ESLint see the tests, and a bare `tsc` cannot write to `dist`.
   - A new `tsconfig.build.json` extends it with `"noEmit": false`, `"rootDir": "src"`,
     `"tsBuildInfoFile": "dist/tsconfig.build.tsbuildinfo"`, `"include": ["src"]`, and
     `"exclude": ["src/**/*.test.ts", "src/**/*.test.tsx"]`.
   - `build` becomes `yarn p:build -p tsconfig.build.json`, `build:watch` becomes
     `yarn p:build:watch -p tsconfig.build.json`, and `dev` becomes `yarn build:watch`. A `dev` or
     `build:watch` left on the bare `tsc` reads `tsconfig.json` and emits nothing.
6. **Barrels.** Nothing to change: `scripts/brl.sh` already skips `*.test.ts(x)`, `testing/` and
   `internal/` folders. Put test helpers the package exports for others in `src/testing/`, with a
   `./testing` entry in `exports` that lists `@hux/source` first, as `@hux/datasource` does.
7. **Check.** Run `yarn build` and confirm `dist` has no `src`, `test`, or `*.test.js`.

## Decisions

- **Testcontainers, not a compose file.** A compose file with a fixed port collides when two
  worktrees run at once. Pinning one compose project instead makes the worktrees share a server,
  where branches with different migrations overwrite each other. Testcontainers gives every run its
  own container on a port Docker picks, and removes it afterwards.
- **No `services:` container in CI.** CI runs the same code path as a laptop, using the runner's
  Docker. Pull requests from forks need no secret.
- **A database per test file, copied from a migrated template.** Copying takes about 40 ms, much
  less than migrating again. Files run in parallel without sharing state. Rollback mode costs about
  1 ms per test. Commit mode costs about 10 ms per test, and it is the only way to test code that
  opens its own transaction.
- **`@hux/*` loads from source under Vitest.** Each package's `exports` lists an `@hux/source`
  condition first, and only Vitest asks for it. Tests need no build first (a build takes about 13
  s), edits are picked up in watch mode, and stack traces point at the `.ts` line. Next, tsc, and
  Node ignore the condition and keep using `dist`. Aliases would do the same, but they would have to
  repeat every subpath.
- **jsdom over happy-dom.** The editor relies on `contenteditable`, `Selection`, and `Range`, which
  jsdom implements more completely.
- **The `test` task is not cached.** Declaring its inputs means the migrations, `@hux/testing`, and
  every upstream package's source. A run takes about 10 s, so the cache would save little, and a
  replayed result from another worktree is worse.
- **The port is published on `127.0.0.1`.** `@testcontainers/postgresql` has no option for the host
  address. `LoopbackPostgreSqlContainer` sets the port binding before the container is created. On a
  remote Docker engine it keeps the library's default, because loopback there would be unreachable.
- **An S3 gateway in a container, plus an in-memory fake, both held to one suite.** The R2 code is
  tested against a real S3 server for what only a server shows (signatures, signed headers, expiry,
  status codes). Procedure tests use the fake, which is fast and needs no bucket per test, and the
  shared suite keeps it honest.
- **The test helpers are split by what they import.** `@hux/testing` imports no `@hux` package, so
  `datasource`, `trpc`, and `www` can all depend on it without a cycle. Helpers that need the schema
  or the router live in `@hux/datasource/testing` and `@hux/trpc/testing`. They are plain functions
  with no Vitest import.

## Limits

- Backend tests need Docker. Without it, only `--project dom` in `apps/www` runs.
- The tmpfs mount names the data directory of the `postgres` image (`/var/lib/postgresql/data`).
  When `POSTGRES_IMAGE` changes, check that the new image still keeps its data there, or the suite
  runs on disk and slows down.
- When `DOCKER_HOST` names a socket that does not answer, Testcontainers silently falls back to
  `/var/run/docker.sock` if that one works.
- There is no coverage report.
- `fetchTRPC` builds a new handler for each request, so state a handler keeps across requests (its
  runtime and context factory) is tested by calling `createTRPCFetchHandler` once and sending
  several requests through it.
- Docker Hub limits anonymous image pulls. If CI hits the limit, point `POSTGRES_IMAGE` at a mirror
  such as `public.ecr.aws/docker/library/postgres:17-alpine`, and `S3_IMAGE` likewise.
- A commit-mode test that times out is not stopped, and rows it writes after its timeout reach the
  file's later tests (see "When a test times out"). A timed-out test no longer hangs the run, and a
  rollback-mode test can no longer write after its timeout. A database handle that refuses
  statements once its test is over would end it (#102).
- Eight dom tests still replace `@platejs/math` and the math kit with stand-ins. Their comments give
  KaTeX's stylesheet as the reason, but the dom project now inlines the package (`inlineDeps` in
  `apps/www/vitest.config.ts`), so the real kit could load (#103).
- The S3 gateway is not R2. The contract suite checks the rules both share; R2's own behaviour
  (lifecycle rules, CORS, the custom domain) is checked against a real bucket, by hand.
