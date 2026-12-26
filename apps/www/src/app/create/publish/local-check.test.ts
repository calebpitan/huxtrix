import { POST_IMAGE_LIMIT } from '@hux/content'

import { describe, expect, test } from 'vitest'

import type { Draft } from '@/compositions/editor/TextEditorProvider'
import type { SpaceChoice, SpacesState } from '@/compositions/editor/chosen-space'
import { initialDraft } from '@/compositions/editor/draft-store'

import { localPublishProblems } from './local-check'

const SPACE = '01JF0000000000000000SPACE1'
const spaces = [{ id: SPACE, slug: 'tech', name: 'Tech' }] as unknown as SpaceChoice[]

const paragraph = (text: string) => ({ type: 'p', children: [{ text }] })

function article(draft: Partial<Draft> = {}): Draft {
  return {
    ...initialDraft,
    type: 'article',
    title: 'A title',
    spaceId: SPACE,
    body: [paragraph('Some words.')],
    ...draft,
  }
}

function post(draft: Partial<Draft> = {}): Draft {
  return { ...initialDraft, type: 'post', body: [paragraph('Hello')], ...draft }
}

const check = (draft: Draft, spacesState: SpacesState = 'ready') =>
  localPublishProblems(draft, { spaces, spacesState })

const reasons = (draft: Draft, spacesState: SpacesState = 'ready') =>
  check(draft, spacesState).map((problem) => `${problem.field} ${problem.reason}`)

describe('an article', () => {
  test('with a title, a space and some words: nothing to refuse', () => {
    expect(check(article())).toEqual([])
  })

  test('a blank title, by the server rule (invisible characters count as blank)', () => {
    expect(reasons(article({ title: ' \u200B\u2800 ' }))).toEqual(['title title-missing'])
  })

  test('no space', () => {
    expect(reasons(article({ spaceId: null }))).toEqual(['space space-missing'])
  })

  test('a space the loaded list does not hold is not found; while loading or failed, the server decides', () => {
    const gone = article({ spaceId: '01JF00000000000000000GONE1' })
    expect(reasons(gone, 'ready')).toEqual(['space space-not-found'])
    expect(reasons(gone, 'loading')).toEqual([])
    expect(reasons(gone, 'error')).toEqual([])
  })

  test('six tags, counted after normalising (two spellings of one tag are one)', () => {
    expect(reasons(article({ tags: ['a', 'b', 'c', 'd', 'e', 'f'] }))).toEqual([
      'tags tags-too-many',
    ])
    expect(reasons(article({ tags: ['a', 'A ', 'b', 'c', 'd', 'e'] }))).toEqual([])
  })

  test('a gallery from the composer is refused, not dropped', () => {
    expect(reasons(article({ media: [{ assetId: 'one' }] }))).toEqual(['media article-has-gallery'])
  })

  test('an empty body', () => {
    expect(reasons(article({ body: [paragraph('')] }))).toEqual(['body body-empty'])
    expect(reasons(article({ body: '' }))).toEqual(['body body-empty'])
  })

  test('a block the reader cannot show is named', () => {
    const toggle = { type: 'toggle', children: [{ text: 'Hidden' }] }
    expect(check(article({ body: [paragraph('x'), toggle] }))).toEqual([
      { field: 'body', reason: 'body-unsupported-block', block: 'toggle' },
    ])
  })

  test('an image still only in this browser is checked as the save sends it: left out', () => {
    const local = { type: 'img', url: 'blob:http://localhost/1', children: [{ text: '' }] }
    expect(check(article({ body: [paragraph('Words'), local] }))).toEqual([])
  })

  test('problems come in the server’s field order', () => {
    expect(reasons(article({ title: '', spaceId: null, body: [], tags: [...'abcdef'] }))).toEqual([
      'title title-missing',
      'space space-missing',
      'tags tags-too-many',
      'body body-empty',
    ])
  })
})

describe('a short post', () => {
  test('needs no title and no space', () => {
    expect(check(post())).toEqual([])
  })

  test('an empty post', () => {
    expect(reasons(post({ body: [paragraph('  ')] }))).toEqual(['body body-empty'])
  })

  test('a gallery with no text is a post', () => {
    expect(check(post({ body: [paragraph('')], media: [{ assetId: 'one' }] }))).toEqual([])
  })

  test('eleven images', () => {
    const media = Array.from({ length: 11 }, (_, index) => ({ assetId: `asset-${index}` }))
    expect(reasons(post({ media }))).toEqual(['media media-too-many'])
  })

  test('281 characters, by the composer’s count', () => {
    expect(reasons(post({ body: [paragraph('x'.repeat(280))] }))).toEqual([])
    expect(reasons(post({ body: [paragraph('x'.repeat(281))] }))).toEqual(['body post-too-long'])
  })

  test('an article body that the composer does not show', () => {
    const body = [{ type: 'h1', children: [{ text: 'Heading' }] }, paragraph('Words')]
    expect(reasons(post({ body }))).toEqual(['body post-body-not-short'])
  })

  test('a space the loaded list does not hold', () => {
    expect(reasons(post({ spaceId: '01JF00000000000000000GONE1' }))).toEqual([
      'space space-not-found',
    ])
  })
})

describe('the images of a post, all told: cover, gallery and body', () => {
  const images = (n: number) =>
    Array.from({ length: n }, (_, index) => ({
      type: 'img',
      assetId: `01JFASSET${String(index).padStart(17, '0')}`,
      children: [{ text: '' }],
    }))

  test(`${POST_IMAGE_LIMIT} pass, one more is refused`, () => {
    const at = article({ body: [paragraph('Words'), ...images(POST_IMAGE_LIMIT)] })
    const over = article({ body: [paragraph('Words'), ...images(POST_IMAGE_LIMIT + 1)] })
    expect(reasons(at)).toEqual([])
    expect(reasons(over)).toEqual(['body body-too-many-images'])
  })

  test('the cover counts, and an image used twice counts once', () => {
    const at = [paragraph('Words'), ...images(POST_IMAGE_LIMIT - 1)]
    const over = [paragraph('Words'), ...images(POST_IMAGE_LIMIT)]
    expect(
      reasons(article({ body: at, cover: { assetId: '01JFCOVER00000000000000000' } })),
    ).toEqual([])
    expect(
      reasons(article({ body: over, cover: { assetId: '01JFCOVER00000000000000000' } })),
    ).toEqual(['body body-too-many-images'])
    expect(reasons(article({ body: [...over, ...images(1)] }))).toEqual([])
  })
})

test('a body that is not a JSON array cannot be opened, so it cannot be published', () => {
  expect(reasons(article({ body: 'not json' }))).toEqual(['body body-unreadable'])
})

describe('the images the last save will carry once the uploads settle', () => {
  type Phase = 'uploading' | 'ready' | 'failed' | 'canceled' | 'stopped'
  /** Images that know each upload by its id: `up-<phase>-<n>` */
  const images = {
    resolve: (ref: { uploadId: string } | { assetId: string }) => {
      if (!('uploadId' in ref)) return { phase: 'stored' } as never
      const phase = ref.uploadId.split('-')[1] as Phase
      if (phase === 'stopped') {
        return {
          phase: 'upload',
          upload: { phase: 'waiting-for-draft', wait: { kind: 'stopped', reason: 'failed' } },
        } as never
      }
      return { phase: 'upload', upload: { phase } } as never
    },
    savedRef: (ref: { uploadId: string } | { assetId: string }) => {
      if ('assetId' in ref) return ref
      return ref.uploadId.startsWith('up-ready') ? { assetId: `asset-of-${ref.uploadId}` } : null
    },
  }
  const withImages = (draft: Draft) =>
    localPublishProblems(draft, { spaces, spacesState: 'ready', images })
  const empty = [paragraph('')]

  test('a post of pictures only passes while they upload or once ready', () => {
    for (const uploadId of ['up-uploading-1', 'up-ready-1']) {
      expect(withImages(post({ body: empty, media: [{ uploadId }] }))).toEqual([])
    }
  })

  test('a post whose only pictures failed or were canceled is empty', () => {
    for (const uploadId of ['up-failed-1', 'up-canceled-1', 'up-stopped-1']) {
      expect(
        withImages(post({ body: empty, media: [{ uploadId }] })).map((problem) => problem.reason),
      ).toEqual(['body-empty'])
    }
  })

  test('without the images, an upload does not count', () => {
    expect(reasons(post({ body: empty, media: [{ uploadId: 'up-ready-1' }] }))).toEqual([
      'body body-empty',
    ])
  })

  test('eleven pictures still uploading are too many; one that failed is not counted', () => {
    const media = Array.from({ length: 11 }, (_, index) => ({ uploadId: `up-uploading-${index}` }))
    expect(withImages(post({ media })).map((problem) => problem.reason)).toEqual(['media-too-many'])
    media[0] = { uploadId: 'up-failed-0' }
    expect(withImages(post({ media }))).toEqual([])
  })

  test("an article's cover counts while it uploads, and a failed one only by the cover it replaces", () => {
    // The body holds as many images as a post may: a cover that counts makes one too many.
    const atLimit = Array.from({ length: POST_IMAGE_LIMIT }, (_, index) => ({
      type: 'img',
      assetId: `body-${index}`,
      children: [{ text: '' }],
    }))
    const reasonsWith = (cover: Draft['cover']) =>
      withImages(article({ cover, body: [paragraph('Words'), ...atLimit] })).map(
        (problem) => problem.reason,
      )
    expect(reasonsWith(null)).toEqual([])
    expect(reasonsWith({ uploadId: 'up-uploading-c', replaces: null })).toEqual([
      'body-too-many-images',
    ])
    expect(reasonsWith({ uploadId: 'up-failed-c', replaces: null })).toEqual([])
    expect(reasonsWith({ uploadId: 'up-failed-c', replaces: 'old-cover' })).toEqual([
      'body-too-many-images',
    ])
  })

  test('a body image still uploading is checked as an image, one that failed is left out', () => {
    const node = (uploadId: string) => ({ type: 'img', uploadId, children: [{ text: '' }] })
    expect(withImages(article({ body: [paragraph('Words'), node('up-uploading-1')] }))).toEqual([])
    expect(withImages(article({ body: [node('up-failed-1')] })).map((p) => p.reason)).toEqual([
      'body-empty',
    ])
  })
})
