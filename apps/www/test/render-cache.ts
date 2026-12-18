/**
 * A stand-in for React's `cache` that plays one Server Component render. React's own memoises only
 * under the `react-server` condition inside a render; anywhere else, a test included, it is a
 * pass-through. This one memoises each wrapped function, by its arguments, until `newRender()`.
 *
 * ```ts
 * const render = await vi.hoisted(async () => (await import('../test/render-cache')).renderCache())
 * vi.mock('react', async (importActual) => ({
 *   ...(await importActual<typeof import('react')>()),
 *   cache: render.cache,
 * }))
 * ```
 */
export function renderCache() {
  const memos = new Set<Map<string, unknown>>()
  return {
    newRender: () => {
      for (const memo of memos) memo.clear()
    },
    cache: <F extends (...args: never[]) => unknown>(fn: F): F => {
      const memo = new Map<string, unknown>()
      memos.add(memo)
      return ((...args: never[]) => {
        const key = JSON.stringify(args)
        if (!memo.has(key)) memo.set(key, fn(...args))
        return memo.get(key)
      }) as F
    },
  }
}
