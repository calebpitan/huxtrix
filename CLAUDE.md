# Huxtrix - Claude Instructions

## Project Overview

A blogging, micro-blogging, journaling, and media space, providing a way for authors, media experts,
and anyone to form a community and earn a few bucks for their compeling work.

Yarn 4 monorepo (`yarn@4.6.0`), Node `>=26.0.0` (see `.nvmrc`), built with Turbo. Node 25 and later
no longer bundle corepack: run `npm i -g corepack && corepack enable` once per Node install.

- `apps/www`: Next.js app (React, tRPC, Plate editor)
- `apps/api`: placeholder, no code yet
- `packages/`: `auth`, `datasource`, `logger`, `trpc`
- `devtools/`: shared ESLint (`@hux/eslint`) and TypeScript (`@hux/tsconfig`) presets
- `docs/`: feature documentation, see `docs/README.md`

## Commands

Run from the repo root.

- `yarn dev`: run the apps
- `yarn build`: build the workspace packages
- `yarn typecheck`
- `yarn lint` and `yarn lint:fix`
- `yarn test`: Vitest in every workspace. Backend tests need Docker running; see
  `docs/internal/testing.md`
- `yarn format`: Prettier over `ts`, `tsx`, and `md`
- `yarn ds:generate` and `yarn ds:migrate`: Drizzle migrations

## Workflow

- Every feature change ships its documentation in the same change. Follow the
  `feature-implementation` skill.
- Implement UI from a design with the `implement-design` skill.
- Write components with the `react-components` skill: props as an interface, and event handlers
  that are more than a short inline call as named `handle*` const arrow functions, named for what
  they do.
- File and read tickets with the `write-issue` skill. GitHub Issues is the tracker; see
  `docs/internal/issue-tracking.md`.
- Open pull requests with the `create-pr` skill.
- Address review comments on a pull request with the `address-pr-comments` skill.

## Component files

A file that exports a component exports that one component. Name the file after that component, in
the same casing: `FeaturedHackCard` lives in `FeaturedHackCard.tsx`.

Another component that needs to be exported gets its own file. The parent imports the files and
composes them.

A helper that is not a component can stay in the file, or in a file that exports no component. A
component that is not exported can stay beside the one component that renders it.

### Where a component lives

- A component that must be reusable lives in `apps/www/src/components/`.
- `apps/www/src/components/ui/` is for shadcn components, including Plate components fetched through
  shadcn. Leave those files with the names the CLI wrote. Do not add an app component there.
- Reusable bases live in `apps/www/src/components/`, outside `ui/`. A family can share a folder
  there, such as `images/` or `dialog/`.
- A domain component that composes those bases lives in `apps/www/src/compositions/`, collected with
  the others of its kind under a common folder. `apps/www/src/compositions/card/` is built on the
  shadcn card and sits in compositions because those cards are for posts, featured posts, and post
  previews. Keep that kind of component in compositions rather than in `apps/www/src/app/`.
- A component stays in `apps/www/src/app/` only when it is overly specific to one page and the
  chance of reuse outside that page or its subpages is extremely low.
