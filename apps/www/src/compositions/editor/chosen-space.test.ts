import { Laptop } from 'lucide-react'
import { describe, expect, test } from 'vitest'

import { type SpaceChoice, resolveChosenSpace } from './chosen-space'

const tech: SpaceChoice = {
  id: '01M9Y2C500074A10NRQBD1ETSP',
  slug: 'tech',
  name: 'Tech',
  icon: Laptop,
}
const removedId = '01M9Y2C5FFAAAAAAAAAAAAAAAA'

describe('resolveChosenSpace', () => {
  test('no id is none, whatever the list is doing', () => {
    expect(resolveChosenSpace(null, [], 'loading')).toEqual({ kind: 'none' })
    expect(resolveChosenSpace(null, [tech], 'ready')).toEqual({ kind: 'none' })
    expect(resolveChosenSpace(null, [], 'error')).toEqual({ kind: 'none' })
  })

  test('an id the list holds is chosen', () => {
    expect(resolveChosenSpace(tech.id, [tech], 'ready')).toEqual({ kind: 'chosen', space: tech })
  })

  test('an id while the list is still loading is pending', () => {
    expect(resolveChosenSpace(tech.id, [], 'loading')).toEqual({ kind: 'pending' })
  })

  test('an id a loaded list does not hold is none', () => {
    expect(resolveChosenSpace(removedId, [tech], 'ready')).toEqual({ kind: 'none' })
  })

  test('an id when the list failed is none', () => {
    expect(resolveChosenSpace(tech.id, [], 'error')).toEqual({ kind: 'none' })
  })
})
