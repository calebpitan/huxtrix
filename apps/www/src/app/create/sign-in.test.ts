import type { Session } from '@hux/auth'

import { unauthorized } from 'next/navigation'
import { beforeEach, describe, expect, test, vi } from 'vitest'

import { unauthorizedMetadata } from '@/compositions/error/metadata'

import { requireSignIn, signedInMetadata } from './sign-in'

const state = vi.hoisted(() => ({ session: null as Session | null }))

// The real module reads the app's config and a database; the check needs only the session.
vi.mock('@/lib/auth/server', () => ({
  getSession: () => Promise.resolve(state.session),
}))

// The real unauthorized() refuses to run without Next's authInterrupts flag. Like the real one,
// the stand-in throws, so nothing after the call runs.
vi.mock('next/navigation', async (importActual) => ({
  ...(await importActual<typeof import('next/navigation')>()),
  unauthorized: vi.fn(() => {
    throw new Error('unauthorized')
  }),
}))

const signedIn: Session = {
  user: { id: 'user-1', email: 'author@example.test', name: 'An Author', image: null },
  expires: '2099-01-01T00:00:00.000Z',
}

const pageMetadata = { title: 'Create — Huxtrix', description: 'Get creative' }

beforeEach(() => {
  state.session = null
  vi.mocked(unauthorized).mockClear()
})

describe('signed out', () => {
  test('requireSignIn calls unauthorized()', async () => {
    await expect(requireSignIn()).rejects.toThrow('unauthorized')
    expect(unauthorized).toHaveBeenCalledOnce()
  })

  test("signedInMetadata returns the 401 page's metadata", async () => {
    await expect(signedInMetadata(pageMetadata)).resolves.toBe(unauthorizedMetadata)
    expect(unauthorized).not.toHaveBeenCalled()
  })
})

describe('signed in', () => {
  beforeEach(() => {
    state.session = signedIn
  })

  test('requireSignIn lets the page render', async () => {
    await expect(requireSignIn()).resolves.toBeUndefined()
    expect(unauthorized).not.toHaveBeenCalled()
  })

  test("signedInMetadata returns the page's own metadata", async () => {
    await expect(signedInMetadata(pageMetadata)).resolves.toBe(pageMetadata)
  })
})
