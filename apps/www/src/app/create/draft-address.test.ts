import { describe, expect, test, vi } from 'vitest'

import { type AddressWindow, addressCreatedDraft } from './draft-address'

const ID = '01JF0000000000000000000000'

function fakeWindow(pathname: string, state: unknown, search = '', hash = '') {
  const replaceState = vi.fn<History['replaceState']>()
  const win: AddressWindow = {
    location: { pathname, search, hash },
    history: { state, replaceState },
  }
  return { win, replaceState }
}

const NEXT_STATE = {
  __NA: true,
  _N: true,
  __PRIVATE_NEXTJS_INTERNALS_TREE: { tree: ['', {}] },
  __next_navigation_guard_stack_index: 3,
}

describe('addressCreatedDraft', () => {
  test('/create becomes /create/<id>, with a state Next will take its own keys back into', () => {
    const { win, replaceState } = fakeWindow('/create', NEXT_STATE)

    expect(addressCreatedDraft(ID, win)).toBe(true)

    expect(replaceState).toHaveBeenCalledOnce()
    const call = replaceState.mock.calls[0]
    const state: unknown = call?.[0]
    expect(call?.[2]).toBe(`/create/${ID}`)
    expect(call?.[1]).toBe('')
    // Without `__NA` and `_N`, Next's patched replaceState moves its URL (and `usePathname`);
    // its tree and the guard's index are kept.
    expect(state).toEqual({
      __PRIVATE_NEXTJS_INTERNALS_TREE: { tree: ['', {}] },
      __next_navigation_guard_stack_index: 3,
    })
    // The history's own state object is not changed.
    expect(NEXT_STATE).toHaveProperty('__NA', true)
  })

  test('on the publish step, the address keeps the step', () => {
    const { win, replaceState } = fakeWindow('/create/publish', NEXT_STATE)
    addressCreatedDraft(ID, win)
    expect(replaceState.mock.calls[0]?.[2]).toBe(`/create/${ID}/publish`)
  })

  test('the query and the hash are kept', () => {
    const { win, replaceState } = fakeWindow('/create', null, '?from=feed', '#top')
    addressCreatedDraft(ID, win)
    expect(replaceState.mock.calls[0]?.[2]).toBe(`/create/${ID}?from=feed#top`)
    expect(replaceState.mock.calls[0]?.[0]).toEqual({})
  })

  test('an address that is no longer the new draft’s is left alone', () => {
    for (const pathname of [`/create/${ID}`, `/create/${ID}/publish`, '/', '/ada']) {
      const { win, replaceState } = fakeWindow(pathname, NEXT_STATE)
      expect(addressCreatedDraft(ID, win)).toBe(false)
      expect(replaceState).not.toHaveBeenCalled()
    }
  })
})
