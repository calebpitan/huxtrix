# Logger

`@hux/logger` is the process logger for server code and the console logger for browser code. It is a
technical development feature. A person using the app never sees it, so there is no user doc.

The package keeps one call shape and two runtimes. Node writes
[pino](https://github.com/pinojs/pino). The browser writes `console` with the caller's frame as the
stack reports it. Server-side Effect logs enter the same pino logger.

## Files

| File                                                                     | Role                                                                              |
| ------------------------------------------------------------------------ | --------------------------------------------------------------------------------- |
| [`packages/logger/src/types.ts`](../../packages/logger/src/types.ts)     | `LogLevel`, `LogFields`, and the `Logger` interface                               |
| [`packages/logger/src/caller.ts`](../../packages/logger/src/caller.ts)   | Callsite shape, and the rule that `file` / `line` / `column` belong to the logger |
| [`packages/logger/src/node.ts`](../../packages/logger/src/node.ts)       | Node runtime: pino, `AsyncLocalStorage`, `util.getCallSites`, redaction, flush    |
| [`packages/logger/src/browser.ts`](../../packages/logger/src/browser.ts) | Browser runtime: `console`, stack parse, module-level context                     |
| [`packages/logger/src/effect.ts`](../../packages/logger/src/effect.ts)   | Effect `LoggerLayer` that forwards into the Node logger                           |
| [`packages/logger/src/failure.ts`](../../packages/logger/src/failure.ts) | `describeChain`: a failure's chain by class and code, never by message            |
| [`packages/logger/package.json`](../../packages/logger/package.json)     | Export conditions that pick the runtime                                           |
| [`apps/www/next.config.ts`](../../apps/www/next.config.ts)               | Keeps the Node build external on the Next server                                  |

Both entry files are compiled by `tsc` into `dist/`. The package `exports` map selects which file a
bundler or Node loads. There is no separate browser bundle step.

## Public surface

```ts
interface Logger {
  debug(message: string, fields?: LogFields): void
  info(message: string, fields?: LogFields): void
  warn(message: string, fields?: LogFields): void
  error(message: string, error?: unknown, fields?: LogFields): void
  child(bindings: LogFields): Logger
}
```

`LogLevel` is `'debug' | 'info' | 'warn' | 'error'`. `LogFields` is `Record<string, unknown>`.

| Import                                            | Runtime   | Exports                                                                                         |
| ------------------------------------------------- | --------- | ----------------------------------------------------------------------------------------------- |
| `@hux/logger` with the `browser` export condition | Browser   | `getLogger`, `withLogContext`                                                                   |
| `@hux/logger` otherwise                           | Node      | `getLogger`, `withLogContext`, plus `emitLog` and `captureEffectCallsite` for the Effect bridge |
| `@hux/logger/effect`                              | Node only | `LoggerLayer`                                                                                   |
| `@hux/logger/failure`                             | Both      | `describeChain`, and its types `FailureLink`, `ChainStep` and `DescribeChainOptions`            |

`emitLog` and `captureEffectCallsite` are exported from the Node entry because
[`effect.ts`](../../packages/logger/src/effect.ts) imports them. They are not part of `Logger`. The
supported way to send Effect logs through this package is `LoggerLayer`.

`@hux/logger/effect` has no `browser` condition. It imports `./node.js`.

## Pipeline

Every method funnels into one `write` function in its runtime.

```mermaid
flowchart LR
  caller[Caller] --> api["getLogger / withLogContext"]
  api --> browser[browser.ts]
  api --> node[node.ts]
  effectLog[Effect.log] --> layer[LoggerLayer]
  layer --> emit[emitLog]
  emit --> node
  browser --> consoleOut[console]
  node --> pinoOut[pino]
```

Order inside `write`:

1. If the level is disabled, return. No payload is built and no stack is read.
2. Resolve the callsite. On Node the normal path asks `util.getCallSites` for a fixed frame. The
   Effect path passes a site it already captured. The browser parses `Error().stack`.
3. Copy the caller's fields, delete any `file`, `line`, and `column` they supplied, and set those
   three from the captured site.
4. Attach the error. Node folds it into the pino object as `err`. The browser passes it as its own
   `console` argument.
5. Write. Node calls `target[level](payload, message)` so pino treats the string as the message. The
   browser calls `console[method](message, payload)` or `console[method](message, error, payload)`.

`child` does not log. It returns a logger whose bindings are merged under every later line. On Node
that is `pino.child`. In the browser it is a new object, `{ ...parent, ...next }`, and later keys
win.

## Levels

Ranks used by the browser, low to high: `debug` 10, `info` 20, `warn` 30, `error` 40. A line is
emitted when its rank is greater than or equal to the floor.

| Runtime      | Development    | Otherwise     | Override                                        |
| ------------ | -------------- | ------------- | ----------------------------------------------- |
| Browser      | `debug`        | `warn`        | none                                            |
| Node         | `debug`        | `info`        | `LOG_LEVEL` when it is a pino level             |
| Effect layer | Effect `Debug` | Effect `Info` | none of its own; pino still applies `LOG_LEVEL` |

The browser reads `process.env.NODE_ENV` at module init. Next inlines that value per compile, so the
client has no `LOG_LEVEL`.

Node accepts `LOG_LEVEL` of `fatal`, `error`, `warn`, `info`, `debug`, or `trace`. Any other value
is ignored and the development / production default applies. The `Logger` methods never emit `trace`
or `fatal`. Those two pino levels only move the threshold: `trace` lets `debug` through, and `fatal`
drops `error` because pino's `fatal` sits above `error`.

Effect levels map onto the four `Logger` levels before pino sees them. An Effect level is a plain
string:

| Effect level            | Logger level |
| ----------------------- | ------------ |
| `All`, `Trace`, `Debug` | `debug`      |
| `Info`                  | `info`       |
| `Warn`                  | `warn`       |
| `Error`, `Fatal`        | `error`      |
| `None`                  | dropped      |

The layer sets `References.MinimumLogLevel`, which is separate from pino. In production an Effect
`Debug` line is discarded by the layer. An Effect `Info` line is handed to pino, and pino may still
drop it when `LOG_LEVEL` is `warn` or higher. An Effect `Fatal` line is emitted as pino `error`.

## Callsites

A callsite is `{ file, line, column }`. [`withCallsite`](../../packages/logger/src/caller.ts) copies
the call's fields, deletes `file`, `line`, and `column`, then writes the captured site. When capture
returns nothing, those three keys stay absent from the per-call object.

Bindings from `child` are merged underneath that object. A captured site overwrites a binding of the
same name. When capture returns nothing, a `child` binding named `file`, `line`, or `column` is what
remains.

### Node

At import, [`node.ts`](../../packages/logger/src/node.ts) checks `process.versions.node`. Major
below 22, or 22 with minor below 14, throws:

`@hux/logger requires Node.js >= 22.14.0 for util.getCallSites. Current: <version>`

The repo `engines.node` field and `.nvmrc` are `>=26.0.0` and `26.14.0`, which is above this floor.
22.14.0 stays the logger's own minimum because it is the version where `util.getCallSites` accepts
`{ sourceMap: true }`.

The same import calls `process.setSourceMapsEnabled(true)`. That flag is process-wide. It is what
lets `getCallSites` apply source maps to TypeScript frames. The host app does not have to turn the
flag on itself.

`readCallSites` calls `util.getCallSites(frameCount, { sourceMap: true })`. If the function is
missing it returns `[]`. The version check runs first, so that branch is a guard rather than the
supported path.

The normal log path asks for 5 frames and uses index 4. The frames, from the inside out, are
`readCallSites`, `callsiteOfCaller`, `write`, the logger method, then the caller. The call shape of
`debug` / `info` / `warn` / `error` is fixed, so the path does not walk. `write` calls this only
after the level check.

`scriptName` values that start with `file:` are passed through `fileURLToPath`. Absolute paths
inside `process.cwd()` are rewritten to a relative path. A relative path that is empty, starts with
`..`, or is still absolute is left unchanged. A missing script name or a null line becomes no
callsite. A null column becomes `0`.

### Browser stack

Browsers have no `util.getCallSites`. [`browser.ts`](../../packages/logger/src/browser.ts) throws
`new Error()`, splits `stack`, and skips the first three lines (`Error`, `callsiteOfCaller`,
`write`). Each remaining line is parsed as one of:

- Chrome: `at fn (file:line:col)`, including an `async` prefix
- Chrome with no function: `at file:line:col` (the function name is stored as empty)
- Firefox: `fn@file:line:col`, where the function is optional

A line that matches none of those is skipped. A frame is also skipped when its function name is
exactly `debug`, `info`, `warn`, `error`, `child`, or `callsiteOfCaller`, or when its file contains
`/packages/logger/` or `/@hux/logger/`. The first frame that survives is the callsite.

The file, line, and column are what the stack reports: a script URL or a bundler module id, with
generated positions. Nothing maps them back to TypeScript, in development or in production. The name
check compares the whole name, so a frame Chrome labels `Object.info` does not match it. In a
production bundle the chunk URL does not contain `/packages/logger/`, so that frame can be reported
as the callsite.

### Effect

Effect invokes the logger from inside its runtime, so the five-frame Node shortcut would point at
Effect or at this package. `captureEffectCallsite` reads 30 frames and walks them:

- Skip empty names, `node:` URLs, and `node:internal`.
- Skip this package (`/packages/logger/` or `/@hux/logger/`).
- Skip `node_modules/effect/`, but remember the first such frame.
- Return the first remaining frame.

If every user-looking frame was inside Effect, the remembered Effect frame is returned. That is a
worse site than application code and a better site than nothing.

`emitLog` writes that site into the pino instance stored for the current `Logger`. The `WeakMap`
from the facade logger to its pino child is how Effect logs pick up `withLogContext` bindings
without putting pino on the `Logger` interface. A logger that was not created in this module falls
back to the root pino instance.

## Context

`getLogger()` returns the logger for the current context, or the root logger when there is none.

On Node the context is an `AsyncLocalStorage<Logger>`. `withLogContext(bindings, fn)` runs `fn`
inside `storage.run(getLogger().child(bindings), fn)`. The child follows `await`, timers, and other
async continuations that Node binds to the async resource. Nested calls stack.

In the browser there is no async-local storage that follows native `async` / `await`.
`withLogContext` saves the module-level logger, replaces it with `current.child(bindings)`, calls
`fn`, and restores the previous logger in `finally`. The `finally` runs when `fn` returns. An
`async` function returns its promise at the first `await`, so the restore happens then, and
`getLogger()` after that `await` is the previous logger.

The child object itself still holds the bindings. Code that needs the context across an `await` in
the browser assigns `const log = getLogger()` before the first `await` and then calls that object.
[`apps/www/src/lib/actions/auth.ts`](../../apps/www/src/lib/actions/auth.ts) does this inside
`withLogContext({ action: 'emailSignIn' }, …)`. Nested synchronous calls still save and restore
correctly, because each call keeps its own `previous`.

## Output

### Node

The root pino logger is created at import.

- `base` is `{ service: process.env.LOG_SERVICE ?? 'www' }`. Every process that imports the package
  shares that default until `LOG_SERVICE` is set.
- Development loads `pino-pretty` with `createRequire(import.meta.url)` and `{ colorize: true }`.
  The package is a devDependency. The `require` sits inside the development branch, so a production
  install that omitted devDependencies does not load it.
- Production uses `pino.destination({ sync: process.env.VERCEL === '1' })`. Vercel sets `VERCEL` to
  `1`. A frozen serverless isolate does not emit `exit`, and a buffered write can be dropped, so
  that destination is synchronous. Other production processes keep pino's asynchronous destination.
- `exit` and `beforeExit` call `destination.flushSync` when it is a function. `pino-pretty` may not
  have it. A throw is written to stderr as `[logger] flush failed: <message>` and is not sent back
  through the logger.

### Browser

`debug` goes to `console.debug`, `info` to `console.info`, and `warn` / `error` to the method of the
same name. The message is the first argument. The fields object, including the callsite, follows.
`error` inserts the thrown value between them when it is not `undefined`.

## Errors

Node builds an `err` field and spreads it after the fields, so a caller-supplied `err` is replaced:

| `error` argument | `err` field                                                             |
| ---------------- | ----------------------------------------------------------------------- |
| `undefined`      | omitted                                                                 |
| `Error` instance | the error, for pino's standard error serializer                         |
| string           | `{ message: string }`                                                   |
| anything else    | `{ message: util.inspect(error, { depth: 6, breakLength: Infinity }) }` |
| inspect throws   | `{ message: 'Unserializable log value' }`                               |

The browser does not serialize the error. It is the extra `console` argument, so DevTools can expand
it.

Effect passes `Cause.pretty(options.cause)` when the cause has at least one reason, and omits it
when `options.cause.reasons` is empty. The pretty string therefore follows the string row above and
is stored as `err.message`. The same record also receives:

- `fiberId`: `#` followed by `options.fiber.id`
- one field per annotation key, read from the fiber's `References.CurrentLogAnnotations`
- `spans`: the span labels from the fiber's `References.CurrentLogSpans`, only when there are any

`formatMessage` leaves a string as it is. Numbers, booleans, `null`, and `undefined` go through
`String`. Arrays are formatted element-wise and joined with a space, which is how Effect passes a
message made of several parts. Other values use `JSON.stringify`, and if that throws, `String`.

## Redaction

Redaction exists only on the Node pino instance. The browser writes the fields it was given.

Pino paths:

- `password`, `token`, `authorization`, `cookie`, `email`
- the same keys one level down (`*.password`, `*.token`, `*.authorization`, `*.cookie`, `*.email`)
- `headers.authorization`, `headers.cookie`

The censor receives the value and the path. It takes the last string segment of the path, so an
array index or a symbol does not hide the field name. When that segment is one of `password`,
`token`, `authorization`, `cookie`, or `email`, and the value is an array of strings, the value is
kept. Every other redacted value becomes `'[Redacted]'`.

The string-array exception is what keeps a validation list visible. The email sign-in action logs
`fields: { email: ['Invalid email'] }`. The key `email` matches `*.email`, and the value is a list
of messages, so the messages stay. A raw email string at `email` or `user.email` is redacted. A
secret nested deeper than one level (`profile.contact.email`) is not on the path list, so pino does
not redact it.

## Failure lines

A failure line names what failed without what anyone typed. An error's message, a database error's
`detail`, `where` and `hint`, and a failed query's statement and parameters can each quote a row or
an input: an email, a name, a token, the text of a draft. So no failure line holds them, and the
error object is never handed to the logger. The API's lines (see [API layer](api.md), Errors and
logging), the sign-in lines below, and the email sign-in action's line are all built with
`describeChain(error, { frames })` from `@hux/logger/failure`:

- Each error down the chain is a link: its class, a `code` only when it matches `^[A-Z0-9_]{1,40}$`
  (a SQLSTATE, a Node error code), a Postgres constraint, table, column and routine name when each
  is an identifier, and, when `frames` is true, up to 8 stack frames of at most 200 characters,
  taken after the exact message so a message over several lines leaves nothing behind.
- The chain goes on with `cause`, and with what the caller's `expand` hook adds. `@hux/trpc` uses
  the hook for the failures of an Effect cause.
- A plain object down the chain gives only the keys named in `failure.ts`, today `provider`, each
  through the identifier rule, and the chain goes on with its `err`. This is the cause Auth.js
  stores, `{ err, ...err.cause, ...extra }`: it holds the spread of the database error, `detail`,
  `where` and `hint` among them, and `query` and `parameters` when postgres.js runs with `debug`. It
  is read by that list, never by the shape of its keys.
- At most 6 links. A chain that leads back to an error already described, through `cause` or `err`,
  stops.
- A getter, a proxy trap or the `expand` hook that throws reads as absent; it never breaks the line.

The rules are tested where they live, in
[`failure.test.ts`](../../packages/logger/src/failure.test.ts).

## Sign-in lines

`initAuth` in `@hux/auth` always hands Auth.js the logger from
[`packages/auth/src/internal/logger.ts`](../../packages/auth/src/internal/logger.ts), with all three
of its levels. Auth.js's own logger is never used: it prints an error's message, the stack of its
cause (which opens with `Failed query: <statement> params: <parameters>`), and the fields of the
database error spread on that cause, and with `debug` it prints the data of every step.
`InitAuthOptions` has no `logger`, so the app cannot replace it, and `internal/` keeps the module
out of the package's barrel.

What those parameters hold depends on the session strategy. Under JWT sessions, the app's, they are
the email, the name, the provider's account id, the OAuth tokens that `linkAccount` stores, and the
hash of a verification token. Under database sessions they are also the session token, which is a
live credential.

- **An error** is one line, `sign-in failed`, with `authError` and `failure`:
  - `authError.type` is the Auth.js `type` (`AdapterError`, `AccessDenied`) or, for an error that is
    not an `AuthError`, its class; `authError.kind` is the Auth.js `kind` (`signIn`, `error`). Both
    must be a short token (`^[A-Za-z][A-Za-z0-9_]{0,63}$`), or they become `AuthError` and `error`:
    a subclass can set them to anything.
  - `failure` is `describeChain` of the error, through Auth.js's cause object to the
    `DrizzleQueryError` and the `PostgresError` under it.
  - The level follows the API's rule. It is `warn`, with no frames, only for an `AuthError` the
    visitor caused (`AccessDenied`, `Verification`, `MissingCSRF`, `CredentialsSignin`, and the
    other types in `CLIENT_ERROR_TYPES`) with nothing under it. Anything with an underlying error is
    `error`, an `AccessDenied` around the `signIn` callback's failed query included.
- **One failure can give two lines.** Auth.js logs a failed adapter call where it wraps it
  (`AdapterError`), and the action that called the adapter can log it again, wrapped once more
  (`SessionTokenError`), or rethrow it to the top, which logs it too. Both lines are left: neither
  holds data, and dropping one would depend on how Auth.js wraps its errors inside.
- **A warning** is `sign-in library warning` with `code`, one of the codes Auth.js warns with
  (`debug-enabled`, `csrf-disabled`, and the rest of its `WarningCode`); anything else is `unknown`.
- **A debug line** is `sign-in step` with `step`, the name Auth.js gives the step
  (`adapter_getUserByEmail`, `request`, `authorization url is ready`) when it matches
  `^[A-Za-z][A-Za-z0-9_ ]{0,63}$`, and `other` when it does not. The step's data is never read.
  - Debug lines are written only when `InitAuthOptions.debug` is true, which `apps/www` sets in
    development, and `LOG_LEVEL` allows debug. The flag is checked by our logger: once a
    `logger.debug` is given, Auth.js calls it whatever `debug` says.
  - What a developer loses: the arguments of each adapter call (email, user, account, token hash,
    session token), the request (URL, body, cookies), the authorization URL, the PKCE, state and
    nonce cookies, the callback's query and body, and an OAuth profile that failed to parse. What
    stays is the order of the steps and the adapter method that ran last before an error.
  - What to use instead: the provider's own requests and responses in the browser's network panel,
    or a local patch that logs what is needed and is never committed. There is no switch that turns
    the data back on: a development server can be pointed at a copy of real data.

The email sign-in action,
[`apps/www/src/lib/actions/auth.ts`](../../apps/www/src/lib/actions/auth.ts), follows the same rule:
its line is `email sign in failed` with `failure` from `describeChain`, and it answers every failure
with the fixed `Sign in failed`, never the error's message.

## Where the app wires it in

These call sites are part of how the running app uses the package. They are not a second
configuration surface.

- [`packages/trpc/src/server/createRuntime.ts`](../../packages/trpc/src/server/createRuntime.ts)
  puts `LoggerLayer` on the managed runtime, so `Effect.log*` inside tRPC effects uses this logger
  and the current async context.
- [`packages/trpc/src/server/trpc.ts`](../../packages/trpc/src/server/trpc.ts) logs procedure
  failures and completions through `getLogger()`. Server failure codes and non-`TRPCError` failures
  use `error`. Other `TRPCError` codes use `warn`. Mutations that succeed log at `info`. Other
  successful procedures log at `debug`.
- [`packages/auth/src/internal/logger.ts`](../../packages/auth/src/internal/logger.ts) is the logger
  `initAuth` hands Auth.js. See [Sign-in lines](#sign-in-lines).
- [`apps/www/src/lib/actions/auth.ts`](../../apps/www/src/lib/actions/auth.ts) logs a failed email
  sign-in with `describeChain`.
- [`apps/www/next.config.ts`](../../apps/www/next.config.ts) lists `pino`, `pino-pretty`, and
  `@hux/logger` in `serverExternalPackages`. Next's server compiler leaves the package on Node's
  resolver. The server keeps the Node entry, `util.getCallSites`, and pino's destination. Client
  bundles still follow the `browser` export condition.

## Decisions

**One `Logger` interface, chosen by export condition.** Call sites import `@hux/logger` and stay
free of `if (window)` branches. The package `browser` condition points types and runtime at
`dist/browser.js`. The default condition points at `dist/node.js`. `tsc` emits both. A bundler that
honors `exports.browser` loads the console implementation. Node loads pino.

**The level check is the first thing `write` does.** Disabled lines do not parse stacks or allocate
the payload.

**The browser is quieter in production than the server.** The client floor is `warn` outside
development, and it cannot be lowered with an environment variable, because the client bundle only
has the inlined `NODE_ENV`. The server floor is `info`, and operators can set `LOG_LEVEL` to a pino
level. Effect's layer floor matches the server (`Debug` in development, `Info` otherwise) because
Effect logs run on Node.

**Node callsites use `util.getCallSites` with source maps, so Node is `>=22.14.0`.** That API is
what turns a compiled frame back into a TypeScript file without a second source-map walker on the
server. The version is checked at import so an older Node fails immediately.
`process.setSourceMapsEnabled(true)` is process-wide because `getCallSites` only applies maps when
the flag is on.

**The normal Node path reads a fixed frame.** `debug`, `info`, `warn`, and `error` all call `write`,
which calls `callsiteOfCaller`, which calls `readCallSites`. Index 4 of a 5-frame list is the
caller. A walk on that hot path would revisit the same four internal frames on every line.

**Effect captures its own site and injects it.** The Effect runtime sits many frames above the
`Effect.log` call, so the fixed index would be wrong. `captureEffectCallsite` walks up to 30 frames,
skips Node internals, this package, and `effect`, and keeps the first Effect frame only as a
fallback. `emitLog` then writes through the pino child for the current async context, which is how
an Effect log inside `withLogContext` keeps those bindings.

**The browser parses `Error().stack` and accepts Chrome and Firefox frames.** The first three lines
(`Error`, `callsiteOfCaller`, and `write`) are skipped. Further logger frames are skipped by method
name and by path, including `child` and `callsiteOfCaller`, so a wrapper frame is not reported as
the caller.

**`file`, `line`, and `column` on the per-call fields are reserved.** The captured site owns those
keys. Caller-supplied values on the per-call fields are deleted, including when capture returns
nothing, so a caller value cannot occupy the callsite.

**Context follows `await` only on Node.** `AsyncLocalStorage` is the mechanism Node provides for
that. The browser saves and restores a module singleton around the synchronous part of the callback.
The comment in `browser.ts` records why a continuation cannot inherit it: native `async` / `await`
never calls `Promise.prototype.then`, so the singleton cannot follow the continuation. Holding the
logger object returned before the first `await` is the supported way to keep bindings across that
gap.

**Development Node is pretty; production Node is pino JSON; Vercel production is synchronous.**
`pino-pretty` is loaded only in development, via `createRequire`, and it is a devDependency so
production installs do not need it. Synchronous destination is limited to `VERCEL === '1'` because
that is where the isolate can freeze without `exit`. Everywhere else, async destination plus
`flushSync` on `exit` and `beforeExit` drains the buffer. Flush failures go to stderr so a failure
to flush cannot recurse into pino.

**The service name defaults to `www`.** One web app is the process that ships this logger today.
`LOG_SERVICE` overrides `base.service` when another process imports the package.

**Node serializes errors into `err`; the browser leaves them as console values.** Pino's serializer
understands `Error`. Strings and other thrown values become `{ message }` so the JSON stays one
shape, with `util.inspect` at depth 6 for objects and a fixed `'Unserializable log value'` when
inspect throws. Spreading `err` after the fields means the argument to `error()` wins over a field
also named `err`. The browser passes the value through so DevTools retains the live object.

**Effect annotations, fiber id, and span labels are fields.** They are the structured part of an
Effect log line. The cause is pretty-printed into the error argument, so it goes through the same
`err` path as any other string. Empty causes are omitted.

**Secrets are redacted on the server, and a list of field-error strings is not.** The censored keys
are `password`, `token`, `authorization`, `cookie`, and `email`, at the top level and one level
down, plus the two header paths. The censor looks at the last string path segment. A `string[]` on
one of those keys stays, because validation messages such as `fields.email: ['Invalid email']` are
not the secret. Any other value on those paths is `'[Redacted]'`. The browser does not redact.
Client logs are local console output, and the production client floor is `warn`.

**Next does not bundle the package on the server.** `serverExternalPackages` includes `pino`,
`pino-pretty`, and `@hux/logger` so the server process loads the Node entry and pino's real
destination. Bundling that entry would pull the Node implementation through the server compiler and
drop `util.getCallSites` and the destination behavior the flush path depends on.

## Limits

- The package's tests cover `describeChain` only. The Node and browser runtimes have none.
- Browser `withLogContext` does not follow `await`. Overlapping async calls on the module singleton
  see whichever logger was restored last. The logger object captured before the first `await` keeps
  the bindings it was created with.
- Browser callsites are generated script URLs or module ids. Source maps are not consulted.
- The browser name check is an exact match, so a method frame Chrome prefixes with `Object.` is only
  skipped by its path. In production that frame can be reported as the callsite.
- Browser fields are not redacted.
- Redaction paths are one level deep, plus `headers.authorization` and `headers.cookie`. A secret
  under a longer path is written as given.
- `LOG_LEVEL=fatal` silences every method on `Logger`, and it silences Effect lines after they have
  been mapped to `error`.
- `LOG_LEVEL` on the client does nothing.
- `setSourceMapsEnabled(true)` applies to the whole Node process, not only to this logger.
- `captureEffectCallsite` stops at 30 frames. If the application frame is deeper, the fallback is
  the first Effect frame it saw, or nothing.
