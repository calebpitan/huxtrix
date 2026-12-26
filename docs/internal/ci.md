# CI

## Purpose

Every pull request and every push to `main` is typechecked, linted, tested, and built before it can
be trusted. Before this workflow existed, nothing checked a pull request: package lint was a silent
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
9. `yarn test`: every workspace's Vitest tests, through turbo: `@hux/testing`, `@hux/logger`,
   `@hux/auth`, `@hux/datasource`, `@hux/trpc` and `@hux/www`. Backend tests start Postgres in a
   container on the runner's Docker; see [Testing](testing.md). `@hux/logger`'s tests need no
   database; `@hux/auth`'s start their own container, as each workspace with the database does. The
   step sets `TESTCONTAINERS_RYUK_DISABLED`, because the runner is discarded after the job and needs
   no reaper container.
10. `yarn workspace @hux/www build`: the Next production build with Turbopack.
11. Check the browser bundle: fails when `apps/www/.next/static` holds a marker of `sharp` or
    `aws4fetch`. See [The browser bundle](#the-browser-bundle).

Each command exits non-zero on failure, and the job stops at the first failing step. Lint warnings
do not fail the job. `@hux/www` has two today; see [Known warnings](#known-warnings).

### Lint preset

`devtools/eslint` is the shared preset, `@hux/eslint`. It runs on ESLint 10 with flat config.

- `base.js`: `@eslint/js` recommended, `typescript-eslint` recommended, type-checked, and stylistic
  type-checked rules, `eslint-plugin-turbo`, and `eslint-plugin-unused-imports`. Type information
  comes from `parserOptions.projectService`.
- `libs.js`: `base.js` for the packages, with `@typescript-eslint/no-explicit-any` off.
- `next.js`: `base.js` for `@hux/www`, plus `@eslint-react/eslint-plugin` with its
  `recommended-type-checked` preset, `@next/eslint-plugin-next` recommended and core web vitals, and
  `eslint-plugin-react-hooks` 7 recommended.

Each workspace's `eslint.config.js` imports one of these. `apps/www/eslint.config.js` also ignores
`src/components/ui/**` and `src/components/editor/**`, the shadcn and Plate files, so no rule here
applies to them.

### Known warnings

`yarn lint` reports no errors and two warnings, both `@next/next/no-img-element` in `@hux/www`:
`compositions/card/FeedPreview.tsx` and `compositions/editor/cover-chip.tsx`.

The ESLint 10 upgrade (#48) left six `@eslint-react` warnings and one
`react-hooks/incompatible-library` warning. #57 fixed all of them in code; no rule is turned off:

- `no-clone-element`, in three places. `AppBarPassthrough` hands the bar's ref to the `AppBarSlot`
  inside it through `AppBarSlotRefContext`. `BottomBarItems` sizes the icon from a wrapping `span`
  that also carries `aria-hidden`. `AnimatedProfileAnchor` registers its own ref and reads its `y`
  from `useAnimatedProfile`, so `AnimatedProfile` no longer takes `anchorRef`.
- `no-array-index-key`. `ImageGrid` keys a cell by its URL, with the occurrence appended when the
  same URL repeats in a run.
- `no-forward-ref`. `ProfileHeader` takes `ref` as a prop.
- `no-unnecessary-use-prefix`. The ref combiner calls no hooks, so it is `forkRef` in
  `apps/www/src/lib/fork-ref.ts`, not `useForkRef` under `hooks/`.
- `incompatible-library`. `ProfileEditor` reads `formState.isDirty` in place of a `watch`
  subscription and a deep compare, which also drops the `lodash.isequal` dependency.

### Build-time environment

`next build` evaluates `apps/www/src/lib/config/server.ts` while it collects page data, and that
module validates `process.env` with zod. The step sets placeholders for the two required values that
have no default. Every route is dynamic, so the build connects to neither of them.

| Variable               | Placeholder                          | Why the build needs it                                             |
| ---------------------- | ------------------------------------ | ------------------------------------------------------------------ |
| `DATABASE_URL`         | `postgres://ci:ci@localhost:5432/ci` | Required, and must parse as a URL. The build never connects to it. |
| `SERVER_EMAIL_ADDRESS` | `ci@example.com`                     | Required string. No email is sent at build time.                   |

`NODE_ENV` is set to `production` by `next build`. `BASE_URL` has a default. The auth variables in
`apps/www/.env.example` and `CRON_SECRET` are read only when a request is handled. The object
storage variables (`R2_*`, `IMAGES_BASE_URL`) are read at build time and need none: with none set,
the app builds and runs, and uploads answer `storage-unavailable`; a partial set fails the build
(see [Image uploads](uploads.md#configuration)). CI sets none. The workflow holds no secrets, and
the S3 gateway image the storage tests use pulls anonymously.

### The browser bundle

`sharp` and `aws4fetch` are server-only. After the www build, the step "Check the browser bundle"
runs

```sh
grep -rlE 'aws4fetch|@img/sharp|libvips|VipsForeignLoad|sharp\.(block|unblock|concurrency)' apps/www/.next/static
```

and fails the job, listing the files, when it finds anything. Each marker is found under
`apps/www/.next/server`, so the pattern does match the code it guards against. The step also fails
when `apps/www/.next/static` is missing, so a build output that moved cannot make the check pass
with nothing read.

### Running the same checks locally

From the repository root, with the Node in `.nvmrc` and corepack enabled:

```sh
yarn install --immutable
yarn build
yarn typecheck
yarn lint
yarn test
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
- **`@eslint-react/eslint-plugin` replaces `eslint-plugin-react`.** `eslint-plugin-react` 7.37 has
  no release that supports ESLint 10, and crashes under it when `settings.react.version` is
  `detect`. `@eslint-react` 5 requires ESLint 10 and needs no React version setting.
- **The `recommended-type-checked` preset.** In `@eslint-react` 5.30 `recommended-typescript` holds
  the same rules as `recommended`. `recommended-type-checked` adds one rule that needs type
  information, `no-leaked-conditional-rendering`. `base.js` already turns on `projectService`, so
  the rule costs no extra setup.
- **`eslint-plugin-react-hooks` owns the hook rules.** `@eslint-react` ships its own copy of nine of
  them: `rules-of-hooks`, `exhaustive-deps`, `set-state-in-effect`, `set-state-in-render`, `purity`,
  `static-components`, `use-memo`, `unsupported-syntax`, and `error-boundaries`. With both on, one
  problem is reported twice. `next.js` turns the `@eslint-react` copies off. This is the reverse of
  the plugin's `disable-conflict-eslint-plugin-react-hooks` preset, which turns the `react-hooks`
  versions off. The `react-hooks` versions stay because they come from the React team with the
  compiler's own analysis, and because `preserve-manual-memoization` and `incompatible-library`
  exist only there.
- **Every `react-hooks` 7 rule is on.** `react-hooks/refs`, `react-hooks/set-state-in-effect`, and
  `react-hooks/preserve-manual-memoization` were off while 24 findings in existing hooks and
  providers were fixed for [issue #33](https://github.com/calebpitan/huxtrix/issues/33). New code
  follows the same forms:
  - A value that comes from the browser and can differ between the server and the client, such as a
    media query or whether the component has hydrated, is read with `useSyncExternalStore` and a
    server snapshot. It is not copied into state from an effect.
  - A value computed once on mount is `useState(() => ...)`, not a ref read during render.
  - A ref is read and written in effects and handlers only. A hook that takes a ref names the
    parameter with a `Ref` suffix, which is how the React Compiler's analysis knows it is one.
  - An effect may set state from a ref it measures, such as an element's size. Other state is set in
    the callback of the subscription the effect creates.
- **Ref variables end in `Ref`.** `@eslint-react/naming-convention-ref-name` is on, so a `useRef`
  result is named `ref` or ends in `Ref`.
- **`eslint-config-next`, `@eslint/eslintrc`, and `eslint-plugin-only-warn` are gone.** Nothing
  imported them. `eslint-config-next` also pulled in `eslint-plugin-import` and
  `eslint-plugin-jsx-a11y`, which do not support ESLint 10.
- **CI does not restore turbo's cache.** Only the Yarn cache is restored, so every CI run lints,
  typechecks, and builds from scratch. A stale cache cannot make CI green.
- **The Yarn cache goes through `actions/cache`, not `setup-node`'s `cache: yarn`.** `setup-node`
  looks up the cache folder before the corepack step runs, when no Yarn 4 is on the path yet.
- **`typecheck` depends on `^build`.** The app and the packages typecheck against each other's
  `dist`, so a type guard that spans them, such as the save queue's check that every reason
  `draft.save` can refuse with has a message, only fires on a fresh build. CI builds before it
  typechecks, so its time does not change.
- **`@hux/www` typecheck runs `next typegen`.** `next-env.d.ts` is generated and ignored by git, so
  a fresh clone has no declarations for image imports until Next writes it. `next typegen` writes it
  without a build and needs no environment values.
- **Placeholders over making routes dynamic.** The routes are already dynamic. Only module-level
  config validation needs the values, so placeholders are enough and no app code changed.
- **No `services:` block for Postgres.** The Test step uses Testcontainers on the runner's Docker,
  the same code path as a local run, so the way CI provides the database is the way every laptop
  does. No secret is read, so pull requests from forks run it. The job name is unchanged, because a
  required check may be bound to it.
- **Actions pinned to a major version.** `checkout@v7`, `setup-node@v7`, and `cache@v6` were the
  current majors when the workflow was written.

## Limits

- Requiring the check before merging is a branch protection setting. The repository owner turns it
  on in GitHub; this workflow does not.
- The job runs on Linux only.
- `eslint-plugin-unused-imports` is imported by `devtools/eslint/base.js` but declared in the root
  `package.json`, not in `devtools/eslint/package.json`.
- Turbo shares its local cache between git worktrees. A cached `yarn lint` replays another
  checkout's log, paths included. Use `yarn lint --force` to see this checkout's run.
