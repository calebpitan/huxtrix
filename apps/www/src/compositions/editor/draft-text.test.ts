import { describe, expect, test } from 'vitest'

import { countWords, graphemeCount, plainTextFromPlateBody } from './draft-text'

describe('graphemeCount', () => {
  test('is 0 for an empty string', () => {
    expect(graphemeCount('')).toBe(0)
  })

  test('counts ASCII characters one each', () => {
    expect(graphemeCount('hello')).toBe(5)
  })

  test('counts an emoji joined with zero-width joiners as one', () => {
    expect(graphemeCount('👩‍👩‍👧‍👦')).toBe(1)
  })

  test('counts a flag as one', () => {
    expect(graphemeCount('🇳🇬')).toBe(1)
  })

  test('counts a letter with a combining accent as one', () => {
    expect(graphemeCount('é')).toBe(1)
  })
})

describe('countWords', () => {
  test('is 0 for empty or blank text', () => {
    expect(countWords('')).toBe(0)
    expect(countWords(' \n\t ')).toBe(0)
  })

  test('splits on any run of whitespace', () => {
    expect(countWords('  one two\t\tthree\n\nfour ')).toBe(4)
  })
})

describe('plainTextFromPlateBody', () => {
  test('is empty for an empty body', () => {
    expect(plainTextFromPlateBody('')).toBe('')
  })

  test('is empty for a body that is not JSON', () => {
    expect(plainTextFromPlateBody('{not json')).toBe('')
  })

  test('joins blocks with a newline and inline children with nothing', () => {
    const body = JSON.stringify([
      { type: 'h1', children: [{ text: 'Title' }] },
      { type: 'p', children: [{ text: 'Hello, ' }, { text: 'world', bold: true }] },
    ])

    expect(plainTextFromPlateBody(body)).toBe('Title\nHello, world')
  })

  test('ignores nodes with neither text nor children', () => {
    const body = JSON.stringify([
      { type: 'p', children: [{ text: 'kept' }, { bold: true }, 42, { text: ' too' }] },
    ])

    expect(plainTextFromPlateBody(body)).toBe('kept too')
  })
})
