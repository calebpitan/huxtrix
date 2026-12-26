import { type ReactNode, isValidElement } from 'react'

import { TRPCReactProvider } from '@hux/trpc/react'

import { afterEach, expect, test, vi } from 'vitest'

import { RootLayout } from './Root'

// Signed out, so the layout makes no tRPC call of its own.
vi.mock('@/lib/auth/server', () => ({ getSession: () => Promise.resolve(null) }))

// The real module opens the app's database at import. Signed out, nothing reads it.
vi.mock('@/lib/datasource', () => ({ database: {} }))

afterEach(() => {
  vi.unstubAllEnvs()
})

/** The props of the first element of `type` in a rendered tree, searched through `children`. */
function findProps(node: ReactNode, type: unknown): Record<string, unknown> | undefined {
  if (Array.isArray(node)) {
    for (const child of node as ReactNode[]) {
      const found = findProps(child, type)
      if (found) return found
    }
    return undefined
  }
  if (!isValidElement<Record<string, unknown>>(node)) return undefined
  if (node.type === type) return node.props
  return findProps(node.props.children as ReactNode, type)
}

/** What the Server Component sends to the tRPC provider besides its children. */
async function providerPropsBesidesChildren() {
  const tree = await RootLayout({ children: null })
  const props = findProps(tree, TRPCReactProvider)
  expect(props).toBeDefined()
  return Object.entries(props ?? {}).filter(([key]) => key !== 'children')
}

// The layout renders on the server. Any prop it hands the provider is serialized into the page,
// and an address computed here is the server's own, not the one the browser loaded the page from.
test('hands the tRPC provider no address', async () => {
  expect(await providerPropsBesidesChildren()).toEqual([])
})

test("hands the tRPC provider no address on Vercel, where the server's own is VERCEL_URL", async () => {
  vi.stubEnv('VERCEL_URL', 'preview.example.test')

  const props = await providerPropsBesidesChildren()

  expect(props).toEqual([])
  expect(JSON.stringify(props)).not.toContain('preview.example.test')
})
