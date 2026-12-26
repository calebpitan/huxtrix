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
| [`packages/trpc/src/server/trpc.ts`](../../packages/trpc/src/server/trpc.ts)                     | `publicProcedure`, `protectedProcedure`, failure logging                              |
| [`packages/trpc/src/server/transaction.ts`](../../packages/trpc/src/server/transaction.ts)       | `runInTransaction`: one transaction per mutation                                      |
| [`packages/trpc/src/server/meta.ts`](../../packages/trpc/src/server/meta.ts)                     | `ProcedureMeta`: the options a procedure sets with `.meta()`                          |
| [`packages/trpc/src/server/mapEffectError.ts`](../../packages/trpc/src/server/mapEffectError.ts) | Maps an Effect failure to a `TRPCError`                                               |
| [`packages/trpc/src/server/failureLog.ts`](../../packages/trpc/src/server/failureLog.ts)         | The failure line and the answer to refused input, with no author text                 |
| [`packages/trpc/src/server/requestLimit.ts`](../../packages/trpc/src/server/requestLimit.ts)     | The request byte cap                                                                  |
| [`packages/trpc/src/server/transformer.ts`](../../packages/trpc/src/server/transformer.ts)       | Input decoding: the depth guard, shared references dropped                            |
| [`packages/trpc/src/limits.ts`](../../packages/trpc/src/limits.ts)                               | `TRPC_MAX_BATCH_SIZE`, shared by the handler and the client                           |
| [`packages/trpc/src/services/injection.ts`](../../packages/trpc/src/services/injection.ts)       | Effect service tags: `DatabaseDep`, `DatabaseSessionDep`, repositories, auth, storage |
| [`packages/trpc/src/services/storage/`](../../packages/trpc/src/services/storage/)               | `Storage`, its R2 implementation, and the timeouts and retries of each call           |
| [`packages/datasource/src/type.ts`](../../packages/datasource/src/type.ts)                       | `Database` (the root handle) and `DatabaseSession`                                    |

### Request path

```mermaid
flowchart LR
  route["route.ts"] --> handler["createTRPCFetchHandler"]
  handler --> context["createContext (auth)"]
  context --> pub["publicProcedure: session, transaction, logging"]
  pub --> prot["protectedProcedure: needs a session with a user id"]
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
(`AuthMiddlewareDep`), object storage (`StorageDep`), and the logger layer. The `storage` dependency
(of the handler and of the in-process caller alike) is optional: without it, every storage call
fails with `StorageNotConfiguredError`, the `asset` procedures answer `storage-unavailable`, and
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
`SpaceRepositoryDep`, `TagRepositoryDep`, `DraftRepositoryDep`, `PostRepositoryDep`,
`PostTagRepositoryDep`, and `AssetRepositoryDep` (see [Drafts, posts, and assets](drafts.md)).
`ctx.runEffect` runs the effect on the runtime with those services provided, and maps a failure
through `mapEffectError`.

### Transactions

- **Mutation**: `runInTransaction` opens a transaction on the root handle and runs the rest of the
  chain inside it: `protectedProcedure`, input parsing, the resolver, and output parsing. When the
  chain succeeds, the transaction commits. When it fails for any reason (a tagged error, a defect, a
  refused session, invalid input, output that fails its schema), the transaction rolls back and the
  call's own error goes to the client unchanged.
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
means changing that list in review. The list is `['asset.confirm']`; see
[Image uploads](uploads.md#the-calls) for how its steps stay safe without a transaction.

### Batching

The web client sends calls made in the same tick as one HTTP request (`httpBatchLink`). tRPC runs
the calls in a batch concurrently, each with the same context. Each mutation gets its own
transaction and its own pooled connection, so one call's failure does not change another's outcome.
A batch with a failed call answers with status 207 and one result or error per call.

A batch holds at most `TRPC_MAX_BATCH_SIZE` calls (10, in
[`packages/trpc/src/limits.ts`](../../packages/trpc/src/limits.ts), which holds no server code so
the client can import it). The handler sets it as tRPC's `maxBatchSize`: a larger batch is refused
whole with 400, and none of its calls runs. The client's `httpBatchLink` sets it as `maxItems` and
splits a larger batch into several requests, so the app never meets the refusal. The largest batch
the app sends today is three calls, on the create page.

### Request limits

Two guards run for every call that arrives over HTTP, before tRPC hands the call to its procedure.
Both failures happen inside tRPC while it reads the request, so a procedure or a middleware could
not catch them. Each throws a `TRPCError` that tRPC gives every call in the request, with its own
reason.

- **Byte cap**, [`requestLimit.ts`](../../packages/trpc/src/server/requestLimit.ts):
  `createTRPCFetchHandler` passes tRPC the request through
  `limitRequestBody(req, REQUEST_MAX_BYTES)`: twice `DRAFT_BODY_MAX_BYTES` from `@hux/content`,
  2,000,000 bytes, so a draft body over its own cap still reaches the save and gets
  `draft-too-large`. tRPC's fetch adapter reads the whole body with no limit of its own. A body
  whose `content-length` is over the cap is refused without reading it; any other body is counted as
  it is read, and the read stops at the first chunk past the cap. The answer is 413
  `PAYLOAD_TOO_LARGE`, reason `request-too-large`, "This request is too large."
- **Input decoding**, [`transformer.ts`](../../packages/trpc/src/server/transformer.ts): the
  server's transformer decodes each call's input with `deserializeInput` and encodes output with
  plain superjson; the client keeps plain superjson both ways.
  - An input nested deeper than 256 objects and arrays is refused before superjson copies it (its
    copy is recursive and overflows the stack at a few thousand levels): 400 `BAD_REQUEST`, reason
    `input-too-deep`, "This request is nested too deeply." The count is iterative.
  - superjson's `meta.referentialEqualities` is dropped, never applied. Applied, it makes one path
    point at another's value, so a small request decodes into a cycle or into a graph that doubles
    at every level. The client sends full copies at every path (superjson does not dedupe by
    default), so the values arrive the same without it; only object identity is lost, and no
    procedure relies on it. Dropping rather than refusing keeps an input that repeats an object
    working.
  - Every own `__proto__` key is deleted from the parsed input, at any depth, in the same walk.
    `JSON.parse` keeps `"__proto__"` as an ordinary key, but superjson's copy assigns it, which
    makes it the copied object's prototype. `constructor` and `prototype` stay ordinary keys.
  - Anything superjson throws while decoding (an unknown class, a path through `__proto__`) is a 400
    "This request could not be read.", never a 500.

In-process callers pass no HTTP body and skip both guards: their input is server code.
[`requestGuards.test.ts`](../../packages/trpc/src/server/requestGuards.test.ts) sends each case by
hand over HTTP and checks that the next request through the same handler still succeeds.

### Callers

- **Browser**: `TRPCReactProvider` in
  [`packages/trpc/src/react/client.tsx`](../../packages/trpc/src/react/client.tsx) sends calls with
  `httpBatchLink` to the path `/api/trpc` (`TRPC_PATH`), with no host, so each call goes to the
  origin the page was loaded from and carries its session cookie. The provider takes no address from
  the server. It also renders on the server, where it builds a client of its own that sends nothing:
  the app's client components read with `useQuery`, which fetches only in the browser.
- **Server components**: call the API in process, as the visitor, through `getServerTRPC()` in
  [`apps/www/src/lib/trpc/server.ts`](../../apps/www/src/lib/trpc/server.ts). It wraps the package's
  `createServerTRPC` (below) in React's `cache`, so one render gets one request object. The session
  comes from `getSession` in
  [`apps/www/src/lib/auth/server.ts`](../../apps/www/src/lib/auth/server.ts), `auth()` wrapped in
  `cache`, so the layout, the page and the API read it once per render. The database and the storage
  come from `trpcDependencies()` in
  [`apps/www/src/lib/trpc/dependencies.ts`](../../apps/www/src/lib/trpc/dependencies.ts), which the
  route's handler reads too: the two runtimes are built from the same things and differ only in
  their session reader (the request's cookie for the route, the render's for the caller). `caller`
  returns data the server renders; `trpc` and `queryClient` prefetch queries that `RootLayout`
  dehydrates for the browser, under the same keys the browser's `useQuery` reads.

  Use `queryClient` only for a query the browser reads too (`user.getByID`, `space.list`). Every
  query in it is dehydrated into the page, a pending one included, and one that then rejects is
  thrown again in the browser and logged by Next as `Error: redacted`. `getUserByUsername` reads
  through `caller` for that reason: a profile's lookup is rendered on the server only, and a name no
  one has is the 404 page with nothing left in the query client.

- **A refused call in a Server Component**: the error is a `TRPCError` thrown in the render.
  `routeRefusal(error)` in
  [`apps/www/src/lib/trpc/refusal.ts`](../../apps/www/src/lib/trpc/refusal.ts) answers
  `UNAUTHORIZED` with `unauthorized()` (the 401 page) and `NOT_FOUND` with `notFound()`. Anything
  else becomes a `ServerCallError` whose message is `API call failed: <code>`, with no cause, so no
  text from the procedure reaches the error page. `classifyRefusal(error)` gives the same choice
  without acting on it; `getUserByUsername` reads `not-found` with it.

  `getSessionUser` (the root layout, the app bar, the error pages) turns any failure into a
  `ServerCallError` and never into a 401 or a 404: it runs around every page, so a refusal there
  would replace every page, the error pages included. A raw `TRPCError` would put its message, which
  can hold the id, in Next's log. The root layout reads the session user through it.

- **In process**: `createServerTRPC({ database, storage, auth })` in
  [`server/server.tsx`](../../packages/trpc/src/server/server.tsx) builds a runtime once and returns
  `forRequest()`, which makes one request object: `caller` (`createCallerFactory(appRouter)`),
  `trpc` (`createTRPCOptionsProxy` with the router, for query options and keys), a `queryClient`,
  and `getContext`. The object reads the session once, on its first call, and builds the context
  with `createTRPCContextInner`. No procedure reads the request: a context without `req` and `res`
  is served like any other.

  | Over HTTP and in process alike                                     | Over HTTP only                               |
  | ------------------------------------------------------------------ | -------------------------------------------- |
  | The session check (`protectedProcedure`)                           | The request guards and the byte cap          |
  | A mutation's own transaction, commit and rollback                  | The batch limit                              |
  | Input validation: a malformed input is `BAD_REQUEST`               | The transformer (superjson, the depth guard) |
  | Output validation: keys outside the schema are dropped             | The error formatter: no `data.reason`        |
  | `mapEffectError`, the failure line and the completion line, `meta` | The handler's `onError`                      |

  A caller in process reads a refusal's reason with `errorReasonOf(error)`, which reads the cause
  the formatter would have read.

  Without the handler's `onError`, a failure before any procedure runs (the session reader threw,
  the runtime did not start) would leave no line in process. `getContext` catches it instead: it
  writes "tRPC request failed" once through `logTRPCHandlerError`, by the failure-log policy, and
  every call of that request object rejects with `INTERNAL_SERVER_ERROR` "The request could not be
  read", the original error kept only as its cause.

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

Use cases fail with tagged errors (`Data.TaggedError`), one folder per domain under
[`server/errors/`](../../packages/trpc/src/server/errors/), each with a `mapError.ts` that gives
every class its code: `user/` and `draft/` (`DraftNotFoundError`, `NOT_FOUND`, `draft-not-found`,
"Draft not found.", shared by the draft API and uploads; the draft API's other refusals are listed
in [Drafts, posts, and assets](drafts.md), Refusals). `mapEffectError` turns a lone typed failure
into its `TRPCError` code through those mappers. A typed failure no mapper knows answers with a
fixed message: `NoResultFoundError` is `NOT_FOUND` "Not found", `MultipleResultsFoundError` is
`CONFLICT` "Conflict", and anything else, a driver error included, is `INTERNAL_SERVER_ERROR`
"Unknown error". A defect or several failures together are `INTERNAL_SERVER_ERROR` "Unknown error"
too, with the Effect cause kept on the error, never sent.

`publicProcedure` writes one line when a call succeeds: info for a mutation and debug for a query. A
procedure sets `.meta({ completedLog: 'debug' })` (or `'info'`) to change its own level, read
through `completedLogLevel` in [`meta.ts`](../../packages/trpc/src/server/meta.ts). It suits a
mutation the client sends often on its own, such as an autosave: production logs at info, so such a
call writes no line when it succeeds. Its failures are logged as any other.

`publicProcedure` writes one log line per failed call: a warning for a client error, an error for a
server fault. The handler's `onError` skips an error that line already recorded. The line is built
by [`failureLog.ts`](../../packages/trpc/src/server/failureLog.ts) and holds what an author typed
nowhere, whatever failed. The walk down the cause chain is `describeChain` from
`@hux/logger/failure`, shared with the sign-in lines (see [Logger](logger.md), Failure lines);
`failureLog.ts` adds the tRPC code, the status, the reason, the failures of an Effect cause, and
zod's issues:

- It never holds a message, a failed query's statement or parameters, a Postgres `detail` or
  `where`, or a stack's header. Each of those can quote the input. The error object is never handed
  to the logger.
- It holds `code`, `httpStatus`, `reason`, and `failure`: each error down the cause chain, and the
  failures of an Effect cause, as its class, how Effect carried it (`fail`, `die`, `interrupt`), a
  `code` only when it matches `^[A-Z0-9_]{1,40}$` (a SQLSTATE, a Node error code, a tRPC code), a
  Postgres constraint, table, column and routine name, and, for a server fault, up to 8 stack
  frames. At most 6 errors and 3 cause failures are described, and a chain that loops stops.
- For refused input it holds at most 10 zod issues, each as its code and path, and `issueCount`, the
  total. A path element is kept when it is a number or an identifier of at most 40 characters;
  anything else, such as a record key, which is the caller's text, is `*`.

The answer to refused input is built the same way: `errorFormatter` replaces tRPC's message, which
is zod's issue list, with the issues' codes, safe paths and zod's own messages (zod 4 puts no input
in them; the message of an unknown key, which names the key, becomes "Unrecognized key").
[`leak.test.ts`](../../packages/trpc/src/server/leak.test.ts) sends a marker through a defect, a
typed driver failure, a jsonb refusal, refused input and an unparsable body, and checks that no log
call, console write or response holds it.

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
failure that stays. It also calls every mutation of the app router, signed out, over HTTP and in
process, and checks that each opens a transaction except the listed ones. See [Testing](testing.md)
for the harness.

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
- **No procedure needs the HTTP request.** `apiProcedure` used to sit between `publicProcedure` and
  `protectedProcedure` and refuse a context without `req` and `res`. Nothing read either, and a call
  made in process has no request, so it was removed (#70): the four procedures readable without a
  session are `publicProcedure`, and `protectedProcedure` is built on `publicProcedure`. Giving an
  in-process call a made-up `Request` was rejected: it would look like request data nothing has.
- **Server Components call in process, not over an HTTP loopback (#70).** The loopback sent to a
  hard-coded `http://localhost:3000` (or `https://$VERCEL_URL`), so a server on another port or host
  called a different server, and it forwarded no cookie, so a protected procedure always answered
  `UNAUTHORIZED`. Forwarding the cookie over HTTP was rejected: it pays a request and a
  serialization round trip per render, and still needs the server's own address. In process, the
  call runs the same procedure chain with the render's session.

- **The browser's address is a path, written in the client.** The root layout, a Server Component,
  used to pass the provider an address from a `server-only` helper. Its `typeof window` check could
  never run there, so the browser was handed the server's own address (`http://localhost:3000`, or
  the deployment's `VERCEL_URL`), serialized into every page. Any other host, port, alias, or custom
  domain then failed as cross-origin. A same-origin path needs nothing from the server, and the
  provider has no address prop for one to arrive through.

## Limits

- Postgres's default isolation, read committed. No retry on a serialization failure or a deadlock;
  such a call fails with a server fault.
- Each in-flight mutation holds one pooled connection. The pool is postgres.js's default of 10
  connections per process, and a batch holds up to 10 calls, so a batch of mutations can take every
  connection and the next request queues.
- A refused mutation (no session, invalid input) still opens and rolls back a transaction.
- Work outside the database, such as an upload or an email, is not rolled back with the transaction.
- Subscriptions are not covered; the app has none.
- On Vercel the platform refuses a request body over 4.5 MB before the handler runs, with its own
  413 that is not shaped as a tRPC answer. The byte cap sits below it, so the app's own refusal is
  the one a client normally meets.
- A record key that looks like a short identifier (a letter, `_` or `$`, then up to 39 letters,
  digits, `_` or `$`) is kept in a refused input's issue path, both in the failure line and in the
  answer; any other key becomes `*`. So an author's text that happens to have that shape, typed as a
  record key, would reach the log. No input schema today has a record whose keys an author types:
  the only record is a draft body node, checked at its top level only, where the keys are the
  editor's, and its values are `unknown`, so it never produces an issue under a key.
- The browser client must be mounted on the same origin as the route: it sends to a path, never to
  another host. The path is written in three places that must change together: the route folder
  `apps/www/src/app/api/trpc/[trpc]`, the route's `endpoint`, and `TRPC_PATH` in the provider.
- The provider's client must not fetch while rendering on the server. A relative path cannot be
  fetched there, so a `useSuspenseQuery` through it would fail during server rendering rather than
  call another server.
- A Server Component's call skips the HTTP layer: the byte cap, the batch limit and the decoding
  depth guard do not run in process. Its input is written by the server, never sent by a client, so
  nothing needs them; input validation still runs.
- `getServerTRPC` and `getSession` hold one value per render only inside a Server Component render.
  In a route handler or a server action React's `cache` is a pass-through: each call makes a new
  request object and reads the session again.
