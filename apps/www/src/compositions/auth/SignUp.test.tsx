import { render, screen } from '@testing-library/react'

import { expect, test, vi } from 'vitest'

import { SignUp } from './SignUp'

// The sign-up buttons call server code that reads the app's config, and the error format imports
// the auth library, which needs Next's server runtime. The switch link needs none of it.
vi.mock('@/lib/auth/server', () => ({ signIn: vi.fn() }))
vi.mock('@/lib/actions/auth', () => ({ emailSignInAction: vi.fn() }))
vi.mock('./format-auth-error', () => ({ formatAuthError: () => undefined }))

test('Sign into your account keeps the way back', () => {
  render(<SignUp redirectTo="/create" />)

  expect(screen.getByRole('link', { name: 'Sign into your account' }).getAttribute('href')).toBe(
    `/signin?callbackUrl=${encodeURIComponent('/create')}`,
  )
})
