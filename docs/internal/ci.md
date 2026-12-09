# CI

## Purpose

Every pull request and every push to `main` is typechecked, linted, and built before it can be
trusted. Before this workflow existed, nothing checked a pull request: package lint was a silent
no-op for months, and turbo replayed those empty lint results from its cache after the script was
fixed.

## Implementation

`.github/workflows/ci.yml` runs one job, `Typecheck, lint, and build`, on `ubuntu-latest`.

### When it runs

- `pull_request`: every pull request, on each push to its branch.
- `push` to `main`: after each merge.

A newer run on the same ref cancels the one in progress (`concurrency` with `cancel-in-progress`).
The job has a 20 minute timeout. The workflow token is read-only (`permissions: contents: read`).

### Steps

1. `actions/checkout@v7`.
2. `actions/setup-node@v7` with `node-version-file: .nvmrc`, so CI uses the same Node as local
   development.
3. `npm install --global corepack` and `corepack enable`. Node 25 and later do not bundle corepack.
   Corepack then provides the Yarn pinned in the root `packageManager` field.
4. `actions/cache@v6` restores the Yarn cache folder (`yarn config get cacheFolder`), keyed on the
   hash of `yarn.lock`.
5. `yarn install --immutable`. It fails when `yarn.lock` does not match the `package.json` files.
6. `yarn build`: the packages, through turbo. The app imports their `dist`.
7. `yarn typecheck`: every workspace, through turbo. `@hux/www` runs `next typegen` first, which
   writes `next-env.d.ts` and `.next/types`. Without them a fresh clone fails on the `*.svg`
   imports.
8. `yarn lint`: every workspace, through turbo.
9. `yarn workspace @hux/www build`: the Next production build with Turbopack.

Each command exits non-zero on failure, and the job stops at the first failing step. Lint warnings,
such as the two `@next/next/no-img-element` warnings, do not fail the job.

### Build-time environment

`next build` evaluates `apps/www/src/lib/config/server.ts` while it collects page data, and that
module validates `process.env` with zod. The step sets placeholders for the two required values that
have no default. Every route is dynamic, so the build connects to neither of them.

| Variable               | Placeholder                          | Why the build needs it                                             |
| ---------------------- | ------------------------------------ | ------------------------------------------------------------------ |
| `DATABASE_URL`         | `postgres://ci:ci@localhost:5432/ci` | Required, and must parse as a URL. The build never connects to it. |
| `SERVER_EMAIL_ADDRESS` | `ci@example.com`                     | Required string. No email is sent at build time.                   |

`NODE_ENV` is set to `production` by `next build`. `BASE_URL` has a default. The auth variables in
`apps/www/.env.example` are read only when a request is handled. The workflow holds no secrets.

### Running the same checks locally

From the repository root, with the Node in `.nvmrc` and corepack enabled:

```sh
yarn install --immutable
yarn build
yarn typecheck
yarn lint
yarn workspace @hux/www build
```

The last command reads `.env.local` locally. To build the way CI does, without your env files, clone
the branch into a scratch folder and pass the placeholders:

```sh
DATABASE_URL=postgres://ci:ci@localhost:5432/ci SERVER_EMAIL_ADDRESS=ci@example.com \
  yarn workspace @hux/www build
```

## Decisions

- **The lint cache stays on, with its real inputs declared.** Each package's `lint` script calls the
  root `p:lint` script, and its config imports the shared preset from `devtools/eslint`, which reads
  the `devtools/tsconfig` presets through type-aware rules. None of these files is inside the
  package, so turbo's default hash did not cover them. The `lint` task in `turbo.json` now lists
  `$TURBO_DEFAULT$` plus `$TURBO_ROOT$/package.json`, `$TURBO_ROOT$/devtools/eslint/*.js`,
  `$TURBO_ROOT$/devtools/eslint/package.json`, and `$TURBO_ROOT$/devtools/tsconfig/*.json`. Changing
  `p:lint` or `devtools/eslint/base.js` was confirmed to turn every package's `lint` into a cache
  miss. Lint takes about 20 seconds uncached, so the cache is worth keeping for local runs, and
  `cache: false` would only hide the next missing input instead of declaring it. A new file outside
  a package that lint depends on must be added to that list.
- **CI does not restore turbo's cache.** Only the Yarn cache is restored, so every CI run lints,
  typechecks, and builds from scratch. A stale cache cannot make CI green.
- **The Yarn cache goes through `actions/cache`, not `setup-node`'s `cache: yarn`.** `setup-node`
  looks up the cache folder before the corepack step runs, when no Yarn 4 is on the path yet.
- **`@hux/www` typecheck runs `next typegen`.** `next-env.d.ts` is generated and ignored by git, so
  a fresh clone has no declarations for image imports until Next writes it. `next typegen` writes it
  without a build and needs no environment values.
- **Placeholders over making routes dynamic.** The routes are already dynamic. Only module-level
  config validation needs the values, so placeholders are enough and no app code changed.
- **Actions pinned to a major version.** `checkout@v7`, `setup-node@v7`, and `cache@v6` were the
  current majors when the workflow was written.

## Limits

- Requiring the check before merging is a branch protection setting. The repository owner turns it
  on in GitHub; this workflow does not.
- There is no test step. The repository has no test suite yet.
- The job runs on Linux only.
