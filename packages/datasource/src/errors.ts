export class DatasourceError extends Error {}

export class NoResultFoundError extends DatasourceError {}

export class MultipleResultsFoundError extends DatasourceError {}

/** A write Postgres refused because of a named constraint. */
export interface ConstraintViolation {
  /** The SQLSTATE: `23505` unique, `23514` check, `23503` foreign key, `23502` not null */
  code: string
  /** The constraint's name, such as `ck_posts_article_has_title` */
  constraint: string
}

/**
 * The constraint a failed query broke, read from the Postgres error under drizzle's
 * `DrizzleQueryError`, or undefined when the failure is not a constraint violation.
 *
 * Map a refused write by this name. Do not log the error's message or `detail` as they are: the
 * message holds the query's parameters, and a check violation's detail holds the whole row.
 */
export function constraintViolation(error: unknown): ConstraintViolation | undefined {
  if (typeof error !== 'object' || error === null) return undefined
  const cause = 'cause' in error ? error.cause : undefined
  const source = typeof cause === 'object' && cause !== null ? cause : error

  const code = 'code' in source && typeof source.code === 'string' ? source.code : undefined
  const constraint =
    'constraint_name' in source && typeof source.constraint_name === 'string'
      ? source.constraint_name
      : undefined

  if (!code?.startsWith('23') || !constraint) return undefined
  return { code, constraint }
}
