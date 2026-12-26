import { render } from '@testing-library/react'

import { expect, test, vi } from 'vitest'

import { forgetDeletedDrafts, markDraftDeleted } from '@/compositions/drafts/deleted-drafts'

import { EditorTestProvider } from '../../../../test/editor'
import { mockNextNavigation, router, setNavigation } from '../../../../test/next-navigation'
import { createTestTRPC } from '../../../../test/trpc'
import { PublishStep } from './step'

vi.mock('next/navigation', () => mockNextNavigation())

// The form's fields are not what this reads, and several import the editor's barrel, whose math
// plugin loads a stylesheet Node cannot.
vi.mock('./PublishSpaceField', () => ({ PublishSpaceField: () => null }))
vi.mock('./checklist', () => ({ PublishChecklist: () => null }))
vi.mock('./cover-field', () => ({ PublishCoverField: () => null }))
vi.mock('./header', () => ({ PublishHeader: () => null }))
vi.mock('./intro', () => ({ PublishIntro: () => null }))
vi.mock('./rewards-field', () => ({ PublishRewardsField: () => null }))
vi.mock('./schedule-field', () => ({ PublishScheduleField: () => null }))
vi.mock('./tags-field', () => ({ PublishTagsField: () => null }))
vi.mock('./visibility-field', () => ({ PublishVisibilityField: () => null }))

const id = '01JF000000000000000000000A'

test.for([
  ['/create/publish', null, '/create'],
  [`/create/${id}/publish`, id, `/create/${id}`],
] as const)('a short post on %s goes back to its own editor', ([pathname, draftId, editor]) => {
  setNavigation({ pathname })
  const trpc = createTestTRPC()

  render(
    <EditorTestProvider draft={{ type: 'post', body: 'x' }} draftId={draftId}>
      <PublishStep />
    </EditorTestProvider>,
    { wrapper: trpc.wrapper },
  )

  expect(router.replace).toHaveBeenCalledExactlyOnceWith(editor)
})

test('an article the editor cannot open goes from its publish step back to its editor', () => {
  setNavigation({ pathname: `/create/${id}/publish` })
  const trpc = createTestTRPC()

  const { container } = render(
    <EditorTestProvider draft={{ type: 'article', title: 'T' }} draftId={id} bodyIssue="unreadable">
      <PublishStep />
    </EditorTestProvider>,
    { wrapper: trpc.wrapper },
  )

  expect(router.replace).toHaveBeenCalledExactlyOnceWith(`/create/${id}`)
  // Nothing of the form, only the provider's probe.
  expect(container.querySelectorAll('section, header, button')).toHaveLength(0)
})

test('the publish step of a draft this tab deleted leaves for the drafts page', () => {
  markDraftDeleted(id)
  setNavigation({ pathname: `/create/${id}/publish` })
  const trpc = createTestTRPC()

  const { container } = render(
    <EditorTestProvider draft={{ type: 'article', title: 'T' }} draftId={id}>
      <PublishStep />
    </EditorTestProvider>,
    { wrapper: trpc.wrapper },
  )

  expect(router.replace).toHaveBeenCalledExactlyOnceWith('/create/drafts')
  expect(container.querySelectorAll('section, header, button')).toHaveLength(0)
  forgetDeletedDrafts()
})
