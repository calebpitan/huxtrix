import { TRPCError } from '@trpc/server'

import superjson from 'superjson'

import { InputTooDeepError } from './errors/request/too-deep'

/**
 * The deepest input the server decodes, counted in objects and arrays from the top of one call's
 * encoded input (superjson's `{ json, meta }` wrapper included). superjson copies its input
 * recursively and overflows the stack at a few thousand levels; this stops long before. It leaves
 * room for a draft body's own limit (128) under the save's wrapper levels.
 */
export const INPUT_MAX_DEPTH = 256

/**
 * One walk over a parsed JSON value: true when it is nested deeper than `max`. With `dropProtoKeys`
 * it also deletes every own `__proto__` key, in place, at any depth. Iterative, so depth itself
 * cannot overflow it.
 */
function walk(value: unknown, max: number, dropProtoKeys: boolean): boolean {
  const stack: [unknown, number][] = [[value, 1]]
  while (stack.length > 0) {
    const next = stack.pop()
    if (next === undefined) break
    const [current, depth] = next
    if (typeof current !== 'object' || current === null) continue
    if (depth > max) return true
    if (dropProtoKeys && Object.hasOwn(current, '__proto__')) {
      Reflect.deleteProperty(current, '__proto__')
    }
    for (const child of Object.values(current)) {
      if (typeof child === 'object' && child !== null) stack.push([child, depth + 1])
    }
  }
  return false
}

/** True when `value` is nested deeper than `max`. Iterative, so depth itself cannot overflow it. */
export function isDeeperThan(value: unknown, max: number): boolean {
  return walk(value, max, false)
}

function malformed(cause?: Error) {
  return new TRPCError({ code: 'BAD_REQUEST', message: 'This request could not be read.', cause })
}

/**
 * Decodes one call's input as superjson does, after two guards:
 *
 * - Depth: an input deeper than `INPUT_MAX_DEPTH` is refused with `input-too-deep` before
 *   superjson touches it.
 * - Shared references: superjson's `meta.referentialEqualities` makes one path point at the value
 *   of another after decoding. It is dropped, never applied. The client sends full copies at every
 *   path (superjson's default, no dedupe), so the values are the same without it; only object
 *   identity is lost, and no procedure relies on it. Applied, it lets a small request decode into
 *   a cycle or a graph that doubles at every level, which the depth guard has already let through.
 *   Dropping rather than refusing keeps an input that happens to repeat an object working.
 *
 * - `__proto__` keys: `JSON.parse` keeps `"__proto__"` as an ordinary own key, but superjson's
 *   copy assigns it, which turns it into the copied object's prototype. Every own `__proto__` key
 *   is deleted from the parsed input, at any depth, before superjson sees it. No procedure takes a
 *   key by that name. `constructor` and `prototype` are ordinary keys and stay.
 *
 * Any other error superjson throws while decoding (an unknown class, a path into `__proto__`) is a
 * 400, never a 500.
 */
export function deserializeInput(input: unknown): unknown {
  if (walk(input, INPUT_MAX_DEPTH, true)) {
    throw new TRPCError({
      code: 'BAD_REQUEST',
      message: 'This request is nested too deeply.',
      cause: new InputTooDeepError(),
    })
  }

  if (typeof input !== 'object' || input === null || Array.isArray(input)) {
    throw malformed()
  }

  const { json, meta } = input as { json?: unknown; meta?: unknown }
  let safeMeta: { values?: unknown } | undefined
  if (typeof meta === 'object' && meta !== null && 'values' in meta) {
    safeMeta = { values: meta.values }
  }

  try {
    return superjson.deserialize({ json, meta: safeMeta } as Parameters<
      typeof superjson.deserialize
    >[0])
  } catch (error) {
    throw malformed(error instanceof Error ? error : undefined)
  }
}

/**
 * The transformer given to `initTRPC`: superjson for everything the server sends, and
 * `deserializeInput` for what it reads. The client keeps plain superjson.
 */
export const trpcTransformer = {
  input: { serialize: superjson.serialize, deserialize: deserializeInput },
  output: superjson,
}
