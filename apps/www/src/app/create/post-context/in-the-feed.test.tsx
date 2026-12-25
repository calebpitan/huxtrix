// The feed preview beside a post draws the cover and the gallery as the session resolves them.
import { render } from '@testing-library/react'

import { afterEach, beforeEach, expect, test, vi } from 'vitest'

import { EditorTestProvider } from '../../../../test/editor'
import {
  controlledTransport,
  storedImage,
  stubElementSize,
  stubPreviews,
} from '../../../../test/uploads'
import { InTheFeed } from './in-the-feed'

vi.mock('@/compositions/editor/use-spaces', () => ({ useChosenSpace: () => ({ kind: 'none' }) }))
vi.mock('../signed-in-author', () => ({
  useSignedInAuthor: () => ({ name: 'Ada', initials: 'A', avatarUrl: undefined }),
}))

let previews: ReturnType<typeof stubPreviews>
let restoreSize: () => void
beforeEach(() => {
  previews = stubPreviews()
  restoreSize = stubElementSize()
})
afterEach(() => {
  restoreSize()
  previews.restore()
})

test("the feed card shows the post's gallery, each image from its stored address", () => {
  render(
    <EditorTestProvider
      draftId="01JF0000000000000000000000"
      draft={{ type: 'post', media: [{ assetId: 'G1' }, { assetId: 'G2' }] }}
      uploads={controlledTransport().deps}
      images={{ images: [storedImage('G1'), storedImage('G2')], complete: true }}
    >
      <InTheFeed />
    </EditorTestProvider>,
  )

  const sources = [...document.querySelectorAll('img')].map((img) => img.getAttribute('src'))
  expect(sources).toEqual(expect.arrayContaining([storedImage('G1').url, storedImage('G2').url]))
})
