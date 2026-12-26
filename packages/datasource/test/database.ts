import { createDatabaseTest } from '@hux/testing/fixtures'

import { datasource } from '../src/datasource'

/** Vitest `test` with the `database`, `tx` (rollback), and `db` (commit) fixtures. */
export const test = createDatabaseTest({
  open: (url) => datasource(url),
  close: (db) => db.$client.end(),
})
