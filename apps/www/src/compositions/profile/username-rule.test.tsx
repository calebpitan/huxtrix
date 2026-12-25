import { USERNAME_NOT_AVAILABLE } from '@hux/content'
import { fireEvent, render, screen } from '@testing-library/react'

import { describe, expect, test, vi } from 'vitest'

import { ProfileEditor } from './ProfileEditor'
import { ProfileSetupForm } from './ProfileSetupForm'

// The app's own paths can never be found as a username, so neither form saves one (#77).

describe('ProfileSetupForm', () => {
  test.each(['settings', 'Bookmarks', 'robots.txt'])(
    'refuses %s as not available, and does not save',
    async (username) => {
      const onSave = vi.fn()
      render(<ProfileSetupForm data={{ firstName: 'Ada', username }} onSave={onSave} />)

      fireEvent.click(screen.getByRole('button', { name: 'Save' }))

      expect(await screen.findByText(USERNAME_NOT_AVAILABLE)).toBeTruthy()
      expect(onSave).not.toHaveBeenCalled()
    },
  )

  test('saves a name that is not reserved', async () => {
    const onSave = vi.fn()
    render(<ProfileSetupForm data={{ firstName: 'Ada', username: 'ada' }} onSave={onSave} />)

    fireEvent.click(screen.getByRole('button', { name: 'Save' }))

    await vi.waitFor(() => {
      expect(onSave).toHaveBeenCalledTimes(1)
    })
  })
})

describe('ProfileEditor', () => {
  test('refuses a reserved name as not available', async () => {
    render(<ProfileEditor initialData={{ givenName: 'Ada', familyName: 'L', username: 'ada' }} />)

    const input = screen.getByDisplayValue('ada')
    fireEvent.change(input, { target: { value: 'Settings' } })
    fireEvent.blur(input)

    expect(await screen.findByText(USERNAME_NOT_AVAILABLE)).toBeTruthy()
  })
})
