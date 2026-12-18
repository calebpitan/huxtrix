import { Effect } from 'effect'

type Settled<A, E> = { ok: true; value: A } | { ok: false; error: E }

/**
 * Runs `work`. A rejection that `isFailure` accepts becomes the effect's typed failure, which the
 * client sees with its own code and reason; anything else is a defect, a server fault.
 */
export function fromAssetWork<A, E>(
  work: () => Promise<A>,
  isFailure: (error: unknown) => error is E,
): Effect.Effect<A, E> {
  return Effect.promise(async (): Promise<Settled<A, E>> => {
    try {
      return { ok: true, value: await work() }
    } catch (error) {
      if (isFailure(error)) return { ok: false, error }
      throw error
    }
  }).pipe(
    Effect.flatMap((settled) =>
      settled.ok ? Effect.succeed(settled.value) : Effect.fail(settled.error),
    ),
  )
}

/** A guard for the errors that are instances of one of `classes` */
export function oneOf<E>(classes: readonly (abstract new (...args: never[]) => E)[]) {
  return (error: unknown): error is E => classes.some((Class) => error instanceof Class)
}
