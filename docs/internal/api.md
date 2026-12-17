# API layer

## Purpose

`@hux/trpc` serves the app's API. This doc covers how a request reaches a procedure, what database
handle the procedure runs on, and where a mutation's transaction starts and ends. It is a technical
feature with no user doc.

## Implementation

### Files

| File                                                                                             | Role                                                                                  |
| ------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------- |
| [`apps/www/src/app/api/trpc/[trpc]/route.ts`](../../apps/www/src/app/api/trpc/[trpc]/route.ts)   | Mounts the handler at `/api/trpc` with the app's database and session reader          |
| [`packages/trpc/src/server/handler.ts`](../../packages/trpc/src/server/handler.ts)               | `createTRPCFetchHandler`: builds the runtime and serves requests                      |
| [`packages/trpc/src/server/createRuntime.ts`](../../packages/trpc/src/server/createRuntime.ts)   | `createTRPCRuntime` and `createSessionContext`                                        |
| [`packages/trpc/src/server/createContext.ts`](../../packages/trpc/src/server/createContext.ts)   | The tRPC context: session, request, response headers, runtime                         |
| [`packages/trpc/src/server/trpc.ts`](../../packages/trpc/src/server/trpc.ts)                     | `publicProcedure`, `apiProcedure`, `protectedProcedure`, failure logging              |
| [`packages/trpc/src/server/transaction.ts`](../../packages/trpc/src/server/transaction.ts)       | `runInTransaction`: one transaction per mutation                                      |
| [`packages/trpc/src/server/meta.ts`](../../packages/trpc/src/server/meta.ts)                     | `ProcedureMeta`: the options a procedure sets with `.meta()`                          |
| [`packages/trpc/src/server/mapEffectError.ts`](../../packages/trpc/src/server/mapEffectError.ts) | Maps an Effect failure to a `TRPCError`                                               |
| [`packages/trpc/src/services/injection.ts`](../../packages/trpc/src/services/injection.ts)       | Effect service tags: `DatabaseDep`, `DatabaseSessionDep`, repositories, auth, storage |
| [`packages/trpc/src/services/storage/`](../../packages/trpc/src/services/storage/)               | `Storage`, its R2 implementation, and the timeouts and retries of each call           |
| [`packages/datasource/src/type.ts`](../../packages/datasource/src/type.ts)                       | `Database` (the root handle) and `DatabaseSession`                                    |

### Request path

```mermaid
flowchart LR
  route["route.ts"] --> handler["createTRPCFetchHandler"]
  handler --> context["createContext (auth)"]
  context --> pub["publicProcedure: session, transaction, logging"]
  pub --> api["apiProcedure: needs req and res"]
  api --> prot["protectedProcedure: needs a session"]
  prot --> proc["procedure: input, resolver, output"]
  proc --> uc["use case / service"]
  uc --> repo["repository"]
```

A procedure's resolver calls `ctx.runEffect(effect)`. Use cases and services read
`DatabaseSessionDep` and the repository tags; they never see the root handle.

### Runtime and context

The route builds its handler on the first request, not at import, and keeps it.
`createTRPCFetchHandler` builds one Effect `ManagedRuntime` per handler, so once per server process
for the route. It holds the database handle (`DatabaseDep`), the session reader
(`AuthMiddlewareDep`), object storage (`StorageDep`), and the logger layer. The handler's `storage`
option is optional: without it, every storage call fails with `StorageNotConfiguredError`, and
nothing else is affected. None of these is per request, and none holds a resource that needs
releasing, so the runtime is never disposed; it lives as long as the handler.

The handler makes its context factory from `createTRPCContext` on the first request and keeps it
once it has resolved. If making it fails, the failure is not kept: the next request tries again.

Per request, the context factory reads the session with `auth()` and builds the tRPC context:
`session`, `req`, `res`, `info`, and `runtime`. The context holds no database handle. The factory is
shared by every request a handler serves, and holds no request's data.

The handle is typed `DatabaseSession`: anything that can open a transaction. The app passes the root
database. A test may pass its rollback transaction, and each mutation then runs in a savepoint
inside it.

Per call, `publicProcedure` picks the session the call runs on and builds its services with
`createSessionContext(session)`: `DatabaseSessionDep`, `UserRepositoryDep`, `AccountRepositoryDep`,
`SpaceRepositoryDep`, and `TagRepositoryDep`. `ctx.runEffect` runs the effect on the runtime with
those services provided, and maps a failure through `mapEffectError`.

### Transactions

- **Mutation**: `runInTransaction` opens a transaction on the root handle and runs the rest of the
  chain inside it: `apiProcedure`, `protectedProcedure`, input parsing, the resolver, and output
  parsing. When the chain succeeds, the transaction commits. When it fails for any reason (a tagged
  error, a defect, a refused session, invalid input, output that fails its schema), the transaction
  rolls back and the call's own error goes to the client unchanged.
- **Commit failure**: when the chain succeeded but the transaction cannot commit, the call fails
  with `INTERNAL_SERVER_ERROR` and the message `Unknown error`; the cause is logged, not sent. The
  usual reason is a statement that failed while the use case caught the error and went on: Postgres
  aborts the transaction at the first failed statement, and postgres.js then refuses to commit.
- **Query**: runs on the root handle, with no transaction.
- **A mutation that opts out**: `.meta({ transaction: 'none' })` runs the mutation on the root
  handle, as a query does. Each statement commits on its own. See
  [Mutations without a transaction](#mutations-without-a-transaction).
- **A nested boundary**: a use case that wants to try a statement and carry on if it fails calls
  `session.transaction(fn)` on `DatabaseSessionDep`. Inside a mutation that is a savepoint: a failed
  statement inside it is rolled back to the savepoint, and the mutation's other writes still commit.
  The alternative is a statement that cannot fail, such as `on conflict do nothing`.

### Mutations without a transaction

`ProcedureMeta` in [`meta.ts`](../../packages/trpc/src/server/meta.ts) holds the options a procedure
sets with `.meta({ ... })`, one optional key per concern. `transaction: 'none'` tells
`publicProcedure` not to open a transaction for that mutation.

Use it only when a mutation has slow work that is not database work and that must sit between its
statements: a call to storage, or image processing. Inside one transaction that work would hold a
pooled connection for its whole length, and the pool has 10.

What it gives up, and what the use case must do instead:

- **No atomicity across statements.** Each statement commits on its own. A write that should go with
  another goes in one statement, or in a short `session.transaction(fn)` of its own.
- **No rollback when a later step fails.** Every write is conditional (on a status, an owner, a
  lease), so a retry or a race is safe, and every intermediate state is one a cleanup can find and
  finish.
- **A refused call may have written.** The use case decides what a refusal leaves behind and says
  so.

[`transaction-optout.test.ts`](../../packages/trpc/src/server/transaction-optout.test.ts) walks the
app router and fails unless the mutations that opt out are exactly the ones it lists. Adding one
means changing that list in review.

### Batching

The web client sends calls made in the same tick as one HTTP request (`httpBatchLink`). tRPC runs
the calls in a batch concurrently, each with the same context. Each mutation gets its own
transaction and its own pooled connection, so one call's failure does not change another's outcome.
A batch with a failed call answers with status 207 and one result or error per call.

### Callers

- **Browser**: `httpBatchLink` to `/api/trpc`.
- **Server components**: today they call the API over an HTTP loopback to the same route, through
  `createExternalTRPC` in
  [`apps/www/src/lib/trpc/server.ts`](../../apps/www/src/lib/trpc/server.ts). That request forwards
  no cookies, so it carries no session: a protected procedure answers `UNAUTHORIZED`.
- **In process**: `createCallerFactory` (in `trpc.ts`) and `createServerTRPC` (in `server.tsx`) call
  procedures through the same middleware chain, so they get the same transaction boundary. Nothing
  calls them yet. The caller builds the context with `createTRPCRuntime({ database, auth })` and
  `createTRPCContext`. `apiProcedure` refuses a call whose context has no `req` or `res`, so an
  in-process caller has to supply both.

### Object storage

`Storage` (`packages/trpc/src/services/storage/types.ts`) is what use cases see: `signUpload`,
`head`, `read` with a byte cap, `write`, `delete`, and `publicUrl`. Two buckets sit behind it:
`uploads`, private, written by the browser through a signed PUT; and `images`, public through the
image host, written only by the server. `createR2Storage` implements it on R2's S3 API.

- `aws4fetch` only signs. Its own `fetch` retries a 5xx or a 429 up to ten times with no timeout, so
  it is never called. Requests go through `send` (`send.ts`) with a policy per operation:

  | Operation        | Timeout per attempt | Retries | Waits before each retry |
  | ---------------- | ------------------- | ------- | ----------------------- |
  | `head`, `delete` | 3 s                 | 2       | 200 ms, 600 ms          |
  | `read`, `write`  | 10 s                | 1       | 400 ms                  |

  Each wait moves by up to 20% either way. A retry happens on a network error, a timeout, a 429, or
  a 5xx. The timeout covers reading the body too. A caller's `signal` (an overall deadline) cuts
  across all of it, and the call fails with `kind: 'aborted'`.

- A failure is a `StorageRequestError` with `operation`, `kind` (`status`, `timeout`, `network`, or
  `aborted`), `status`, and `code`. Its message names no bucket, key, or URL. The network error is
  not kept as a cause, because Node's errors carry a `reason` and an address of their own.
- A signed upload binds the content type, the byte size, and expiry. Keys are checked by `assertKey`
  before any request; `publicUrl` keeps a path on the image host (`http://127.0.0.1:9000/images`).
- Tests use the in-memory storage from `@hux/trpc/testing`. Both implementations pass the same
  suite; see [Testing](testing.md#object-storage-in-tests).

### Errors and logging

Use cases fail with tagged errors (`Data.TaggedError`). `mapEffectError` turns a lone typed failure
into its `TRPCError` code; anything else (a defect, several failures) is `INTERNAL_SERVER_ERROR`
with the message `Unknown error`. `publicProcedure` writes one log line per failed call: a warning
for a client error, an error for a server fault. The handler's `onError` skips an error that line
already recorded.

Every failed call's error carries `data.reason`:

- A tagged error declares a stable, kebab-case `readonly reason`, such as `user-exists`. All the
  reasons are listed in [`errors/reasons.ts`](../../packages/trpc/src/server/errors/reasons.ts) as
  `ERROR_REASONS`, and the client gets them as the `ErrorReason` type.
- `errorFormatter` in `trpc.ts` reads the reason from the `TRPCError`'s cause and adds it to
  `shape.data`. `errorFormatter` is the only place `shape.data` is extended. The client reads
  `error.data.reason` typed as `ErrorReason | null`, with no cast.
- Anything untagged has `reason: null`: a defect, `Unknown error`, invalid input, or a refused
  session.
- In a batch answered with 207, each call's error carries its own reason.

A client switches on the reason, not on the message, which may change.
[`errors/reasons.test.ts`](../../packages/trpc/src/server/errors/reasons.test.ts) checks that every
exported error class has a reason from the list, that no two classes share one, and what reasons a
batch carries over HTTP.

### Tests

[`packages/trpc/src/server/transaction.test.ts`](../../packages/trpc/src/server/transaction.test.ts)
pins the boundary on a router of test procedures, against the Postgres container: what commits, what
rolls back, what the client sees, batches in both orders, savepoints on a rollback-mode transaction,
in-process callers, queries without a transaction, one log line per failed call, and one handler
keeping each request's identity apart. The route's own test sends a batched save beside a refused
one. [`transaction-optout.test.ts`](../../packages/trpc/src/server/transaction-optout.test.ts) pins
the opt-out: the list of mutations that use it, the root handle they run on, and a write before a
failure that stays. See [Testing](testing.md) for the harness.

## Decisions

- **One transaction per mutation, opened in the procedure chain.** The route used to run the whole
  request in one transaction. tRPC turns a failed call into a response, so the transaction committed
  a failed call's writes; and one failed statement rolled back every call in the batch and failed
  the request with a bare 500 (#63). A boundary in the chain makes every mutation atomic by default,
  keeps batched calls independent, and holds for in-process callers, which never pass through the
  route.
- **Rejected: one transaction per request, rolled back when any call fails.** Batched calls stay
  coupled, so a successful call's writes would be undone by its neighbour. A savepoint per call does
  not fix it: the calls run concurrently on the one connection, and savepoints nest as a stack.
  In-process callers would need their own wrapper.
- **Rejected: no default transaction; use cases opt in.** A use case that writes twice and forgets
  to opt in is not atomic. The unit of work that existed for this (`UnitOfWorkFactory`,
  `UserUoWDep`) was unused and was removed: its rollback threw synchronously, which inside
  `Effect.promise` became a defect and so a 500.
- **Queries run without a transaction.** A query does not need one, and it should not hold a
  connection for longer than its statements.
- **The root handle stays off `ctx`.** The context used to expose the session as `ctx.db`; nothing
  read it, and it would let a procedure bypass its transaction. Only `publicProcedure` reads
  `DatabaseDep`.
- **The runtime is built once per handler.** It held the request's transaction before; now nothing
  in it is per request.
- **The context factory is made on the first request and kept once resolved.** Made at import, a
  failure would be cached for the life of the process, and importing the route would already read
  the database. A failure is retried on the next request.
- **The runtime takes any handle that can open a transaction.** On the root database each mutation
  gets a transaction; on a transaction, a savepoint. Tests use both without a cast.
- **`DatabaseSession` is the common supertype** of the root handle and a transaction
  (`PgDatabase<PostgresJsQueryResultHKT, Schema>`), so repositories accept either.
- **An opt-out per procedure, not lazy transactions.** A mutation that reads an object, re-encodes
  it, and writes it back (#75) would hold a connection for seconds. Opening the transaction lazily,
  at the first statement, would still hold it across the slow work that follows. The opt-out is a
  `meta` key, so it is visible on the procedure and countable by a test.
- **The transaction opens before the session check.** It sits in `publicProcedure`, ahead of
  `protectedProcedure`, so a signed-out or invalid mutation opens and rolls back an empty
  transaction. Accepted for now.

## Limits

- Postgres's default isolation, read committed. No retry on a serialization failure or a deadlock;
  such a call fails with a server fault.
- Each in-flight mutation holds one pooled connection. The pool is postgres.js's default of 10
  connections per process, and the handler sets no batch size limit, so a large batch of mutations
  queues for connections.
- A refused mutation (no session, invalid input) still opens and rolls back a transaction.
- Work outside the database, such as an upload or an email, is not rolled back with the transaction.
- Subscriptions are not covered; the app has none.
