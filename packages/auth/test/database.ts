import { datasource } from '@hux/datasource'
import { createDatabaseTest } from '@hux/testing/fixtures'

/** Vitest `test` with the `database`, `tx` (rollback), and `db` (commit) fixtures. */
export const test = createDatabaseTest({
  open: (url) => datasource(url),
  close: (db) => db.$client.end(),
})
