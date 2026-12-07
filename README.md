This is a [Next.js](https://nextjs.org) project bootstrapped with
[`create-next-app`](https://nextjs.org/docs/app/api-reference/cli/create-next-app).

Feature documentation lives in [docs](docs/README.md).

## Getting Started

Copy `.env.example` to `.env.local` and set `DATABASE_URL` to the Supabase Postgres connection
string. Then, from the repo root, run:

```bash
yarn dev
```

This builds the workspace packages (`packages/*`) once, then starts every `dev` task in the Turbo
TUI: `tsc --watch` for each package and `next dev` for `apps/www`. Each task has its own log pane;
use the arrow keys to switch between them and `q` (or `Ctrl+C`) to stop everything.

Open [http://localhost:3000](http://localhost:3000) with your browser to see the result. Changes to
`apps/www` and to the packages reload automatically.

This project uses
[`next/font`](https://nextjs.org/docs/app/building-your-application/optimizing/fonts) to
automatically optimize and load [Geist](https://vercel.com/font), a new font family for Vercel.

## Learn More

To learn more about Next.js, take a look at the following resources:

- [Next.js Documentation](https://nextjs.org/docs) - learn about Next.js features and API.
- [Learn Next.js](https://nextjs.org/learn) - an interactive Next.js tutorial.

You can check out [the Next.js GitHub repository](https://github.com/vercel/next.js) - your feedback
and contributions are welcome!

## Deploy on Vercel

The easiest way to deploy your Next.js app is to use the
[Vercel Platform](https://vercel.com/new?utm_medium=default-template&filter=next.js&utm_source=create-next-app&utm_campaign=create-next-app-readme)
from the creators of Next.js.

Check out our
[Next.js deployment documentation](https://nextjs.org/docs/app/building-your-application/deploying)
for more details.
