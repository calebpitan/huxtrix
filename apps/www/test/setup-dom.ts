import { cleanup } from '@testing-library/react'

import { afterEach } from 'vitest'

import { resetNavigation } from './next-navigation'

// Vitest globals are off, so Testing Library cannot register its own cleanup.
afterEach(() => {
  cleanup()
  resetNavigation()
})
