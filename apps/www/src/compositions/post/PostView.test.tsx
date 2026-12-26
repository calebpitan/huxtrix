import { readableBody } from '@hux/content'
import type { PostReadEntity } from '@hux/trpc'

import { renderToString } from 'react-dom/server'
import { describe, expect, test, vi } from 'vitest'

import { PostView } from './PostView'

vi.mock('server-only', () => ({}))
vi.mock('./katex-styles', () => ({}))

const author: PostReadEntity['author'] = {
  id: '01JX77000000000000000000AA',
  avatar: null,
  names: { first: 'Ada', last: 'Lovelace', name: 'Ada Lovelace' },
  socials: [],
  summary: '',
  username: 'ada',
} as unknown as PostReadEntity['author']

const image = (name: string) => ({
  url: `https://images.test/i/${name}.png`,
  width: 800,
  height: 600,
  animated: false,
})

function post(overrides: Partial<PostReadEntity>): PostReadEntity {
  return {
    id: '01JX770000000000000000P001',
    type: 'article',
    slug: 'engines',
    title: 'On engines',
    subtitle: 'Notes from the mill',
    excerpt: '',
    body: readableBody([{ type: 'p', children: [{ text: 'Body text' }] }], 1, new Map()),
    wordCount: 1200,
    readingMinutes: 6,
    publishedAt: new Date('2026-12-17T23:30:00.000Z'),
    visibility: 'everyone',
    author,
    space: { name: 'Engines' },
    tags: ['zebra', 'apple'],
    cover: image('cover'),
    media: [],
    ...overrides,
  }
}

describe('PostView', () => {
  test('an article: cover, one h1, subtitle, byline, body and tags in order', () => {
    const out = renderToString(<PostView post={post({})} />)

    expect(out.match(/<h1/g)).toHaveLength(1)
    expect(out).toContain('On engines</h1>')
    expect(out).toContain('Notes from the mill')
    expect(out).toContain('https://images.test/i/cover.png')
    expect(out).toContain('href="/ada"')
    expect(out).toContain('Engines')
    expect(out).toContain('6 min read')
    // The UTC calendar day, whatever the server's zone.
    expect(out).toContain('<time dateTime="2026-12-17T23:30:00.000Z">Dec 17, 2026</time>')
    expect(out.indexOf('zebra')).toBeLessThan(out.indexOf('apple'))
    expect(out).not.toContain('Members only')
  })

  test('a members-only post says so', () => {
    expect(renderToString(<PostView post={post({ visibility: 'space' })} />)).toContain(
      'Members only',
    )
  })

  test('a short post: no title, its lines kept, and its media', () => {
    const out = renderToString(
      <PostView
        post={post({
          type: 'post',
          slug: null,
          title: '',
          subtitle: '',
          readingMinutes: null,
          space: null,
          cover: null,
          body: readableBody(
            [{ type: 'p', children: [{ text: 'first line\nsecond line' }] }],
            1,
            new Map(),
          ),
          media: [image('m1'), image('m2')],
        })}
      />,
    )

    expect(out).not.toContain('<h1')
    expect(out).toContain('first line\nsecond line')
    expect(out).toContain('whitespace-pre-wrap')
    expect(out).toContain('https://images.test/i/m1.png')
    expect(out).toContain('https://images.test/i/m2.png')
    expect(out).not.toContain('min read')
  })
})
