import { render, screen } from '@testing-library/react'

import { expect, test, vi } from 'vitest'

import { SignIn } from './SignIn'

// The sign-in buttons call server code that reads the app's config, and the error format imports
// the auth library, which needs Next's server runtime. The switch link needs none of it.
vi.mock('@/lib/auth/server', () => ({ signIn: vi.fn() }))
vi.mock('@/lib/actions/auth', () => ({ emailSignInAction: vi.fn() }))
vi.mock('./format-auth-error', () => ({ formatAuthError: () => undefined }))

test('Create account keeps the way back', () => {
  render(<SignIn redirectTo="/create/publish?x=1&y=2" />)

  expect(screen.getByRole('link', { name: 'Create account' }).getAttribute('href')).toBe(
    `/signup?callbackUrl=${encodeURIComponent('/create/publish?x=1&y=2')}`,
  )
})

test("asks Don't have an account?", () => {
  render(<SignIn />)

  expect(screen.getByText("Don't have an account?")).toBeTruthy()
})
