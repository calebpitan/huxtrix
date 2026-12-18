import { render, screen } from '@testing-library/react'

import { expect, test, vi } from 'vitest'

import { mockNextNavigation, setNavigation } from '../../../test/next-navigation'
import { ForbiddenActions } from './ForbiddenActions'

vi.mock('next/navigation', () => mockNextNavigation())

const CALLBACK = `/signin?callbackUrl=${encodeURIComponent('/ada/backstage')}`

test('nobody signed in: Sign in, back to this page (D9)', () => {
  setNavigation({ pathname: '/ada/backstage', search: '' })

  render(<ForbiddenActions signedIn={false} />)

  expect(screen.getByRole('link', { name: 'Sign in' }).getAttribute('href')).toBe(CALLBACK)
  expect(screen.queryByRole('link', { name: 'Switch account' })).toBeNull()
})

test('someone signed in: Switch account, back to this page (D9)', () => {
  setNavigation({ pathname: '/ada/backstage', search: '' })

  render(<ForbiddenActions signedIn />)

  expect(screen.getByRole('link', { name: 'Switch account' }).getAttribute('href')).toBe(CALLBACK)
  expect(screen.queryByRole('link', { name: 'Sign in' })).toBeNull()
})
