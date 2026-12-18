import { render, screen } from '@testing-library/react'

import { expect, test, vi } from 'vitest'

import { ArticleEditor } from '@/compositions/editor/ArticleEditor'
import { DraftScope } from '@/compositions/editor/DraftScope'
import { TextEditorProvider } from '@/compositions/editor/TextEditorProvider'

import { draftCopy } from '../../../../test/editor'
import { createTestTRPC } from '../../../../test/trpc'
import { CreatePlateController } from '../plate-controller'
import { ArticleOutline } from './outline'

// @platejs/math imports KaTeX's stylesheet, which Node cannot load. The outline needs no math, so
// the editor runs without its equation plugins; the toolbar's equation helpers are never called.
vi.mock('@/components/editor/plugins/math-kit', () => ({ MathKit: [] }))
vi.mock('@platejs/math', () => ({
  insertEquation: vi.fn(),
  insertInlineEquation: vi.fn(),
  getEquationHtml: vi.fn(() => ''),
}))
vi.mock('@platejs/math/react', () => ({
  useEquationElement: vi.fn(),
  useEquationInput: vi.fn(() => ({ props: {} })),
}))

const A = '01JF000000000000000000000A'
const B = '01JF000000000000000000000B'

function body(heading: string) {
  return JSON.stringify([
    { type: 'h2', children: [{ text: heading }] },
    { type: 'p', children: [{ text: 'Some text.' }] },
  ])
}

// The real editor and the real outline under one Plate controller, as on /create: the page's
// scope holds the editor, the sidebar's scope the outline. The outline finds the editor only by
// the id both take from their scope's key.
test("the outline lists the headings of its own scope's article editor", async () => {
  // The space chip asks for space.list; it is never answered, which the outline does not need.
  const trpc = createTestTRPC()
  render(
    <TextEditorProvider>
      <CreatePlateController>
        <DraftScope draftId={A} initial={draftCopy({ body: body('From A') })} page>
          <ArticleEditor />
        </DraftScope>
        <DraftScope draftId={A}>
          <div data-testid="outline-a">
            <ArticleOutline />
          </div>
        </DraftScope>
        <DraftScope draftId={B}>
          <div data-testid="outline-b">
            <ArticleOutline />
          </div>
        </DraftScope>
      </CreatePlateController>
    </TextEditorProvider>,
    { wrapper: trpc.wrapper },
  )

  const outlineA = screen.getByTestId('outline-a')
  expect(await screen.findByRole('button', { name: 'From A' })).toBeTruthy()
  expect(outlineA.textContent).toContain('From A')
  // B has no editor mounted: its outline never shows A's headings.
  expect(screen.getByTestId('outline-b').textContent).toContain('No headings yet')
})
