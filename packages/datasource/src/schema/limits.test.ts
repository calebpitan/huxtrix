import * as content from '@hux/content'

import { describe, expect, test } from 'vitest'

import * as schema from './limits'

/**
 * The database's checks use the copies in `./limits`, because drizzle-kit cannot load
 * `@hux/content`. Each copy must equal the value the browser and the API use.
 */
describe('the limits the checks use', () => {
  test.for([
    ['TITLE_MAX_LENGTH', schema.TITLE_MAX_LENGTH, content.TITLE_MAX_LENGTH],
    ['SUBTITLE_MAX_LENGTH', schema.SUBTITLE_MAX_LENGTH, content.SUBTITLE_MAX_LENGTH],
    ['EXCERPT_MAX_LENGTH', schema.EXCERPT_MAX_LENGTH, content.EXCERPT_MAX_LENGTH],
    ['SLUG_MAX_LENGTH', schema.SLUG_MAX_LENGTH, content.SLUG_MAX_LENGTH],
    ['SLUG_PATTERN', schema.SLUG_PATTERN, content.SLUG_PATTERN],
    ['MEDIA_LIMIT', schema.MEDIA_LIMIT, content.MEDIA_LIMIT],
    ['TAG_LIMIT', schema.TAG_LIMIT, content.TAG_LIMIT],
  ] as const)('%s equals @hux/content', ([, copy, source]) => {
    expect(copy).toBe(source)
  })
})
