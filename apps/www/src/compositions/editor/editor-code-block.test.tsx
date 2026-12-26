// The code block's Copy button, in the editor `ArticleEditorKit` builds. Its check mark is on a
// two-second timer. A timer that outlives its block fires into a page that is gone: in a test run
// that is an error of its own, with every test passed.
import { act, fireEvent, render, screen } from '@testing-library/react'

import { type Value } from 'platejs'
import { Plate, PlateContent, createPlateEditor } from 'platejs/react'
import { type Mock, afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

import { ArticleEditorKit } from '@/compositions/editor/ArticleEditor'

const CODE = 'const answer = 42'
const codeBlock: Value = [
  { type: 'code_block', children: [{ type: 'code_line', children: [{ text: CODE }] }] },
]

/** One code block, drawn as the article screen draws it. */
function mountCodeBlock() {
  const editor = createPlateEditor({ plugins: ArticleEditorKit, value: structuredClone(codeBlock) })
  return render(
    <Plate editor={editor}>
      <PlateContent />
    </Plate>,
  )
}

const copyButton = () => screen.getByRole('button', { name: 'Copy' })

/**
 * Lets the editor's own short timers run out: Slate sets one as it mounts and one a tenth of a
 * second after a click. What is pending afterwards is the button's.
 */
function settleEditor() {
  act(() => {
    vi.advanceTimersByTime(250)
  })
}

/** The icon the button shows: the icons name themselves with a class, and nothing else differs. */
const icon = () => (copyButton().querySelector('.lucide-check') ? 'check' : 'copy')

describe('the code block’s Copy button', () => {
  let writeText: Mock<(text: string) => Promise<void>>

  beforeEach(() => {
    vi.useFakeTimers()
    // jsdom has no clipboard.
    writeText = vi.fn(() => Promise.resolve())
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } })
  })

  afterEach(() => {
    vi.useRealTimers()
    Reflect.deleteProperty(navigator, 'clipboard')
  })

  test('a block that is drawn starts no timer', () => {
    mountCodeBlock()
    settleEditor()

    expect(icon()).toBe('copy')
    expect(vi.getTimerCount()).toBe(0)
  })

  test('Copy writes the block’s text and shows a check for two seconds', () => {
    mountCodeBlock()

    fireEvent.click(copyButton())
    expect(writeText).toHaveBeenCalledExactlyOnceWith(CODE)
    expect(icon()).toBe('check')

    act(() => {
      vi.advanceTimersByTime(1_999)
    })
    expect(icon()).toBe('check')

    act(() => {
      vi.advanceTimersByTime(1)
    })
    expect(icon()).toBe('copy')
    expect(vi.getTimerCount()).toBe(0)
  })

  test('a block removed while its check shows leaves no timer behind', () => {
    const { unmount } = mountCodeBlock()
    fireEvent.click(copyButton())
    settleEditor()
    expect(icon()).toBe('check')
    expect(vi.getTimerCount()).toBe(1)

    unmount()

    expect(vi.getTimerCount()).toBe(0)
  })
})
