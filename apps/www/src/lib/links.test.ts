import { describe, expect, test } from 'vitest'

import { Links, getCallbackPath, getSafeCallbackUrl } from './links'

describe('getCallbackPath', () => {
  test('is the path alone when there is no query', () => {
    expect(getCallbackPath('/create', '')).toBe('/create')
  })

  test('joins the path and the query with one ?', () => {
    expect(getCallbackPath('/create/publish', 'x=1&y=2')).toBe('/create/publish?x=1&y=2')
    expect(getCallbackPath('/create/publish', '?x=1&y=2')).toBe('/create/publish?x=1&y=2')
  })

  test('adds nothing for a query that is only a ?', () => {
    expect(getCallbackPath('/create', '?')).toBe('/create')
  })
})

describe('getSafeCallbackUrl', () => {
  test('passes a path on this site', () => {
    expect(getSafeCallbackUrl('/create/publish?x=1')).toBe('/create/publish?x=1')
  })

  test.each([
    ['a protocol-relative URL', '//evil.example/path'],
    ['a backslash after the slash', '/\\evil.example/path'],
    ['an absolute URL', 'https://evil.example/path'],
    ['an empty value', ''],
    ['a missing value', undefined],
  ])('gives / for %s', (_, value) => {
    expect(getSafeCallbackUrl(value)).toBe('/')
  })

  test('takes the first value of an array', () => {
    expect(getSafeCallbackUrl(['/create', '/elsewhere'])).toBe('/create')
  })
})

describe('Links.signin and Links.signup', () => {
  const callbackPath = '/create/publish?x=1&y=2'

  test.each([
    ['signin', Links.signin],
    ['signup', Links.signup],
  ])('%s keeps a callback with two query parameters through getSafeCallbackUrl', (_, link) => {
    const href = new URL(link(callbackPath), 'http://localhost')

    expect(href.searchParams.getAll('callbackUrl')).toEqual([callbackPath])
    expect(getSafeCallbackUrl(href.searchParams.get('callbackUrl') ?? undefined)).toBe(callbackPath)
  })

  test('fall back to / without a callback', () => {
    expect(Links.signin()).toBe('/signin?callbackUrl=%2F')
    expect(Links.signup()).toBe('/signup?callbackUrl=%2F')
  })
})
