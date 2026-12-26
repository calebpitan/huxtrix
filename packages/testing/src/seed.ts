import type postgres from 'postgres'

/**
 * The schema that holds a copy of every row the migrations seeded. It is made in the template, so
 * every test database has it. It is not `public`, so the truncate never empties it.
 */
export const SEED_SCHEMA = 'hux_seed'

const JOURNAL = '__drizzle_migrations'

/**
 * Copies each `public` table that holds rows after the migrations into {@link SEED_SCHEMA}. Run once,
 * on the template, right after the migrations. It names no table: whatever a migration seeds is
 * kept.
 */
export async function snapshotSeedRows(sql: postgres.Sql) {
  await sql.unsafe(`CREATE SCHEMA ${SEED_SCHEMA}`)

  const tables = await sql<{ name: string }[]>`
    SELECT quote_ident(tablename) AS name
      FROM pg_tables
     WHERE schemaname = 'public' AND tablename <> ${JOURNAL}
  `

  for (const { name } of tables) {
    const [row] = await sql.unsafe<{ seeded: boolean }[]>(
      `SELECT EXISTS (SELECT 1 FROM public.${name}) AS seeded`,
    )
    if (row?.seeded) {
      await sql.unsafe(`CREATE TABLE ${SEED_SCHEMA}.${name} AS TABLE public.${name}`)
    }
  }
}

/** The tables {@link snapshotSeedRows} copied, quoted for SQL. */
export async function seededTables(sql: postgres.Sql): Promise<string[]> {
  const rows = await sql<{ name: string }[]>`
    SELECT quote_ident(tablename) AS name FROM pg_tables WHERE schemaname = ${SEED_SCHEMA}
  `
  return rows.map((row) => row.name)
}

export class SeedRestoreError extends Error {
  override name = 'SeedRestoreError'
}

/**
 * Puts the seeded rows back, inside the caller's transaction, after a truncate. Foreign keys are
 * not checked while it runs (`session_replication_role = replica`), so the order of the tables does
 * not matter. Setting that needs a superuser, which the container's user is.
 */
export async function restoreSeedRows(tx: postgres.TransactionSql, tables: string[]) {
  if (tables.length === 0) return

  try {
    await tx.unsafe('SET LOCAL session_replication_role = replica')
  } catch (error) {
    throw new SeedRestoreError(
      'The test database could not restore the rows the migrations seeded: setting ' +
        'session_replication_role needs a superuser, and the test database user is not one.',
      { cause: error },
    )
  }

  for (const name of tables) {
    await tx.unsafe(`INSERT INTO public.${name} SELECT * FROM ${SEED_SCHEMA}.${name}`)
  }
}
