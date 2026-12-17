import { describe, expect, test } from 'vitest'

import { InvalidKeyError } from './errors'
import { assertKey, normaliseBaseUrl, publicUrlFor } from './keys'

describe('assertKey', () => {
  test.each(['u/01JZ0000000000000000000001', 'i/AbC_-x.webp', 'a'])('accepts %s', (key) => {
    expect(assertKey(key)).toBe(key)
  })

  test.each([
    '',
    '/u/a',
    'u//a',
    'u/../a',
    'u/./a',
    '..',
    'u/a b',
    'u/a?x=1',
    'u/a#b',
    'u/é',
    'x'.repeat(1025),
  ])('refuses %j', (key) => {
    expect(() => assertKey(key)).toThrow(InvalidKeyError)
  })
})

describe('public URLs', () => {
  test.each([
    ['https://images.example.test', 'https://images.example.test/i/a.webp'],
    ['https://images.example.test/', 'https://images.example.test/i/a.webp'],
    ['http://127.0.0.1:9000/huxtrix-images', 'http://127.0.0.1:9000/huxtrix-images/i/a.webp'],
    ['http://127.0.0.1:9000/huxtrix-images/', 'http://127.0.0.1:9000/huxtrix-images/i/a.webp'],
  ])('under %s', (base, expected) => {
    expect(publicUrlFor(normaliseBaseUrl(base), 'i/a.webp')).toBe(expected)
  })

  test.each([
    'ftp://images.example.test',
    'https://images.example.test/?v=1',
    'https://images.example.test/#x',
    'https://user@images.example.test',
    'https://user:secret@images.example.test',
    'https://:secret@images.example.test',
    'images.example.test',
  ])('refuse the base %s', (base) => {
    expect(() => normaliseBaseUrl(base)).toThrow()
  })

  test('refuse a key that would leave the base path', () => {
    const base = normaliseBaseUrl('http://127.0.0.1:9000/huxtrix-images')
    expect(() => publicUrlFor(base, '../other/a.webp')).toThrow(InvalidKeyError)
  })
})
