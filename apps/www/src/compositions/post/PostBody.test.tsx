import { type ReadableImageSource, readableBody } from '@hux/content'

import { renderToString } from 'react-dom/server'
import { describe, expect, test, vi } from 'vitest'

import { POST_BODY_TEXT, PostBody } from './PostBody'

// The reader is server code; these tests draw it in a plain environment.
vi.mock('server-only', () => ({}))
vi.mock('./katex-styles', () => ({}))

const ASSET = '01JFZ3Q8V4K2M5N7P9R1S3T5V7'
const IMAGES = new Map<string, ReadableImageSource>([
  [
    ASSET,
    { url: 'https://images.example.test/i/a.jpg', width: 1200, height: 800, animated: false },
  ],
])

/** A highlighted token, not the block's own class list (which names `.hljs-*` selectors). */
const TOKEN = /(?<![.\w-])hljs-[a-z]/

const t = (text: string, marks: Record<string, unknown> = {}) => ({ text, ...marks })
const p = (...children: unknown[]) => ({ type: 'p', children })

/** The HTML a reader gets for a stored body. */
function html(body: unknown, images: ReadonlyMap<string, ReadableImageSource> = IMAGES) {
  return renderToString(<PostBody body={readableBody(body, 1, images)} />)
}

describe('PostBody draws every type the editors write', () => {
  test('paragraphs and marks', () => {
    const out = html([p(t('plain '), t('bold', { bold: true }), t('code', { code: true }))])
    expect(out).toContain('plain ')
    expect(out).toMatch(/<strong[^>]*>(<span[^>]*>)?bold/)
    expect(out).toMatch(/<code[^>]*>(<span[^>]*>)?code/)
  })

  test('a line break in a short post stays a line break (D10)', () => {
    const out = html([p(t('first line\nsecond line'))])
    expect(out).toContain('first line\nsecond line')
    expect(out).toContain('whitespace-pre-wrap')
  })

  test('the body has no h1: h1 to h3 are drawn one level down', () => {
    const out = html(['h1', 'h2', 'h3', 'h4'].map((type) => ({ type, children: [t(type)] })))
    expect(out).not.toMatch(/<h1[\s>]/)
    expect(out).toMatch(/<h2[^>]*>.*h1.*<\/h2>/)
    expect(out).toMatch(/<h3[^>]*>.*h2.*<\/h3>/)
    expect(out).toMatch(/<h4[^>]*>.*h3.*<\/h4>/)
    expect(out).toMatch(/<h4[^>]*>.*h4.*<\/h4>/)
  })

  test('blockquote and hr', () => {
    const out = html([
      { type: 'blockquote', children: [p(t('quoted'))] },
      { type: 'hr', children: [t('')] },
    ])
    expect(out).toMatch(/<blockquote[^>]*>.*quoted.*<\/blockquote>/)
    expect(out).toMatch(/<hr/)
  })

  test('a link opens in a new tab and says the author chose it', () => {
    const out = html([
      p({ type: 'a', url: 'https://example.test/a', target: '_self', children: [t('here')] }),
    ])
    expect(out).toMatch(/<a[^>]*href="https:\/\/example.test\/a"/)
    expect(out).toContain('target="_blank"')
    expect(out).toContain('rel="ugc nofollow noopener noreferrer"')
    expect(out).not.toContain('_self')
  })

  test('lists, nested, and a task list with read-only boxes', () => {
    const li = (text: string, props: Record<string, unknown> = {}, extra: unknown[] = []) => ({
      type: 'li',
      ...props,
      children: [{ type: 'lic', children: [t(text)] }, ...extra],
    })
    const out = html([
      { type: 'ul', children: [li('a', {}, [{ type: 'ol', children: [li('a1')] }])] },
      { type: 'taskList', children: [li('done', { checked: true }), li('todo')] },
    ])
    expect(out).toMatch(/<ul[^>]*>.*<li[^>]*>.*a.*<ol[^>]*>.*a1/)
    expect(out).toContain('aria-label="Done"')
    expect(out).toContain('aria-label="Not done"')
    expect(out).not.toContain('<input')
  })

  test('an indent-style list is drawn as a list, with no style from the body', () => {
    const out = html([
      { type: 'p', listStyleType: 'disc', indent: 1, children: [t('one')] },
      { type: 'p', listStyleType: 'disc;background:url(//x.test)', children: [t('two')] },
    ])
    expect(out).toMatch(/<ul[^>]*>.*one/)
    expect(out).not.toContain('x.test')
    expect(out).not.toContain('list-style-type')
  })

  test('a code block in a language the picker offers is coloured', () => {
    const out = html([
      {
        type: 'code_block',
        lang: 'javascript',
        children: [{ type: 'code_line', children: [t('const x = 1')] }],
      },
    ])
    expect(out).toMatch(TOKEN)
  })

  test.each(['auto', 'plaintext', 'brainfuck', undefined])(
    'a code block with lang %j is plain',
    (lang) => {
      const out = html([
        {
          type: 'code_block',
          lang,
          children: [{ type: 'code_line', children: [t('const x = 1')] }],
        },
      ])
      expect(out).toContain('const x = 1')
      expect(out).not.toMatch(TOKEN)
    },
  )

  test('a huge code block is drawn plain', () => {
    const line = 'const value = compute(1, 2, 3) // a comment\n'
    const out = html([
      {
        type: 'code_block',
        lang: 'typescript',
        children: [{ type: 'code_line', children: [t(line.repeat(25_000))] }],
      },
    ])
    expect(out).not.toMatch(TOKEN)
  })

  test('an image of the post is drawn from its asset, at its size', () => {
    const out = html([
      { type: 'img', assetId: ASSET, url: 'https://evil.example.test/x.png', children: [t('')] },
    ])
    expect(out).toContain('src="https://images.example.test/i/a.jpg"')
    expect(out).toContain('width="1200"')
    expect(out).toContain('height="800"')
    expect(out).not.toContain('evil.example.test')
  })

  test('an image that is not the post’s is the unavailable frame', () => {
    const out = html([{ type: 'img', url: 'blob:https://app/x', children: [t('')] }])
    expect(out).toContain('Image unavailable')
    expect(out).not.toContain('blob:')
  })

  test('a run of images is a gallery', () => {
    const img = { type: 'img', assetId: ASSET, children: [t('')] }
    const out = html([img, img, img])
    expect(out.match(/<img /g)).toHaveLength(3)
  })

  test('a code block in a quote in a language the highlighter lacks is plain, and quiet', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    try {
      const out = html([
        {
          type: 'blockquote',
          children: [
            {
              type: 'code_block',
              lang: 'mermaid',
              children: [{ type: 'code_line', children: [t('graph TD; A-->B')] }],
            },
          ],
        },
      ])
      expect(out).toContain('graph TD; A--&gt;B')
      expect(out).not.toMatch(TOKEN)
      expect(warn).not.toHaveBeenCalled()
    } finally {
      warn.mockRestore()
    }
  })

  test('elements with an empty children array are drawn', () => {
    const out = html([
      p(t('before')),
      { type: 'p', children: [] },
      { type: 'blockquote', children: [] },
      { type: 'ul', children: [] },
      { type: 'code_block', lang: 'javascript', children: [] },
      p(t('after')),
    ])
    expect(out).toContain('before')
    expect(out).toContain('after')
  })

  test('an unknown node shows its text', () => {
    const out = html([{ type: 'callout', icon: 'x', children: [t('note this')] }])
    expect(out).toContain('note this')
  })

  test('an unreadable body says so, and a truncated one says the rest is not shown', () => {
    expect(renderToString(<PostBody body={{ status: 'unreadable' }} />)).toContain(
      POST_BODY_TEXT.unreadable,
    )
    expect(
      renderToString(
        <PostBody body={{ status: 'ok', nodes: [p(t('x'))] as never, truncated: true }} />,
      ),
    ).toContain(POST_BODY_TEXT.truncated.replace("'", '&#x27;'))
  })
})

describe('PostBody is safe with what an author wrote', () => {
  test('markup in text is escaped', () => {
    const out = html([p(t('<script>alert(1)</script><img src=x onerror=alert(1)>'))])
    expect(out).toContain('&lt;script&gt;')
    expect(out).not.toContain('<script')
    expect(out).not.toContain('<img src=x')
  })

  test.each([
    ['\\href{javascript:alert(1)}{x}'],
    ['\\url{javascript:alert(1)}'],
    ['\\htmlClass{evil}{x}'],
    ['\\htmlData{x=y}{x}'],
    ['\\includegraphics{https://x.test/a.png}'],
  ])('the equation %s makes no link, class, data or image', (tex) => {
    const out = html([{ type: 'equation', texExpression: tex, children: [t('')] }])
    expect(out).not.toMatch(/href=/)
    expect(out).not.toMatch(/<a[\s>]/)
    expect(out).not.toContain('class="evil"')
    expect(out).not.toContain('data-x')
    expect(out).not.toContain('x.test/a.png"')
  })

  test('\\htmlClass, \\htmlId and \\htmlStyle are drawn as their names and set nothing', () => {
    const out = html([
      { type: 'equation', texExpression: '\\htmlClass{evil}{x}', children: [t('')] },
      { type: 'equation', texExpression: '\\htmlId{evil}{x}', children: [t('')] },
      {
        type: 'equation',
        texExpression: '\\htmlStyle{background:url(https://x.test/a.png)}{x}',
        children: [t('')],
      },
    ])
    expect(out).not.toMatch(/class="[^"]*\bevil\b/)
    expect(out).not.toMatch(/\sid="evil"/)
    expect(out).not.toMatch(/style="[^"]*url\(/)
    expect(out).toContain('<mtext>\\htmlClass</mtext>')
  })

  test('a 108-character macro bomb stops at the expansion limit', () => {
    const tex =
      '\\def\\a{xx}' +
      ['b', 'c', 'd', 'e']
        .map((name, i) => `\\def\\${name}{${`\\${'abcd'.charAt(i)}`.repeat(8)}}`)
        .join('') +
      '\\e'
    expect(tex).toHaveLength(108)
    const out = html([{ type: 'equation', texExpression: tex, children: [t('')] }])
    // KaTeX's error for too many expansions, not 8,192 characters of formula (90 KB at 1e9).
    expect(out).toContain('Too many expansions')
    expect(out.length).toBeLessThan(2_000)
  })

  test('a huge rule is capped', () => {
    const out = html([
      { type: 'equation', texExpression: '\\rule{9999em}{9999em}', children: [t('')] },
    ])
    expect(out).toContain('border-right-width:20em')
    expect(out).not.toMatch(/width[:=]"?9999em/)
  })

  test('a malformed equation is drawn as an error with its source escaped', () => {
    const out = html([{ type: 'inline_equation', texExpression: '\\frac{<b>', children: [t('')] }])
    expect(out).toContain('&lt;b&gt;')
    expect(out).not.toContain('<b>')
  })

  test('drawing the whole safety list writes nothing to the console (D12)', () => {
    const spies = (['log', 'info', 'warn', 'error', 'debug'] as const).map((level) =>
      vi.spyOn(console, level).mockImplementation(() => undefined),
    )
    try {
      html([
        p(t('<script>alert(1)</script>')),
        p({ type: 'a', url: 'javascript:alert(1)', children: [t('x')] }),
        { type: 'equation', texExpression: '\\href{javascript:alert(1)}{x}', children: [t('')] },
        { type: 'equation', texExpression: '\\frac{', children: [t('')] },
        { type: 'equation', texExpression: '\\unknownmacro{x} é \\text{ü}', children: [t('')] },
        { type: 'inline_equation', texExpression: '\\rule{9999em}{9999em}', children: [t('')] },
        { type: 'code_block', lang: 'auto', children: [{ type: 'code_line', children: [t('x')] }] },
        {
          type: 'code_block',
          lang: 'brainfuck',
          children: [{ type: 'code_line', children: [t('x')] }],
        },
        { type: 'p', listStyleType: 'disc;color:red', children: [t('x')] },
        { type: 'img', url: 'blob:x', children: [t('')] },
        { type: 'img', assetId: ASSET, children: [t('')] },
        { type: 'img', assetId: ASSET, children: [t('')] },
        { type: 'callout', children: [t('x')] },
        { type: 'date', date: 'soon', children: [t('')] },
        null,
        { type: 'p' },
      ])
      // Every language the picker offers, so none is unknown to the highlighter.
      for (const lang of [
        'ascii',
        'notion',
        'mermaid',
        'flow',
        'markup',
        'abap',
        'agda',
        'solidity',
      ]) {
        html([
          { type: 'code_block', lang, children: [{ type: 'code_line', children: [t('x = 1')] }] },
        ])
      }
      for (const spy of spies) expect(spy).not.toHaveBeenCalled()
    } finally {
      for (const spy of spies) spy.mockRestore()
    }
  })
})
