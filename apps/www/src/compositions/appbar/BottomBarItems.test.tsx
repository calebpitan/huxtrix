import { render, screen } from '@testing-library/react'

import { expect, test, vi } from 'vitest'

import { mockNextNavigation, setNavigation } from '../../../test/next-navigation'
import { BottomBarItems } from './BottomBarItems'

vi.mock('next/navigation', () => mockNextNavigation())

const items = [
  { kind: 'tab' as const, href: '/', isActive: false, label: 'Home', icon: <svg /> },
  { kind: 'tab' as const, href: '/explore', isActive: false, label: 'Explore', icon: <svg /> },
]

test('marks the link for the current pathname as the current page', () => {
  setNavigation({ pathname: '/explore' })

  render(<BottomBarItems items={items} />)

  expect(screen.getByRole('link', { name: 'Explore' }).getAttribute('aria-current')).toBe('page')
  expect(screen.getByRole('link', { name: 'Home' }).getAttribute('aria-current')).toBeNull()
})
