import { render, screen } from '@testing-library/react'

import { expect, test, vi } from 'vitest'

import { mockNextNavigation, setNavigation } from '../../../test/next-navigation'
import { SignInActions } from './SignInActions'

vi.mock('next/navigation', () => mockNextNavigation())

test('both links bring the person back to the current path and query', () => {
  setNavigation({ pathname: '/create/publish', search: 'x=1&y=2' })

  render(<SignInActions />)

  const callback = encodeURIComponent('/create/publish?x=1&y=2')
  expect(screen.getByRole('link', { name: 'Sign in' }).getAttribute('href')).toBe(
    `/signin?callbackUrl=${callback}`,
  )
  expect(screen.getByRole('link', { name: 'Create account' }).getAttribute('href')).toBe(
    `/signup?callbackUrl=${callback}`,
  )
})
