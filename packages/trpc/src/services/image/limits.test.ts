import * as content from '@hux/content'

import { describe, expect, test } from 'vitest'

import * as limits from './limits'
import * as sniff from './sniff'
import {
  AssetNotAnImageError,
  AssetTooLargeError,
  AssetTooManyFramesError,
  AssetTooManyPixelsError,
  AssetTooWideOrTallError,
  AssetTypeNotAllowedError,
} from '../../server/errors/asset'
import { CLEANUP_AGE_SECONDS, CONFIRM_LEASE_SECONDS, CONFIRM_WINDOW_SECONDS } from './limits'

describe('limits', () => {
  test('the cleanup never takes a row a confirm can still claim or hold', () => {
    // The last claim starts at the end of the window and lasts a lease.
    expect(CONFIRM_WINDOW_SECONDS + CONFIRM_LEASE_SECONDS).toBeLessThan(CLEANUP_AGE_SECONDS)
  })
})

describe('the limits an author can meet', () => {
  // The browser reads these from @hux/content. The server must read the very same values, not a
  // copy that could drift.
  test('are the ones in @hux/content', () => {
    expect(sniff.IMAGE_TYPES).toBe(content.IMAGE_TYPES)
    expect(sniff.IMAGE_TYPE_NAMES).toBe(content.IMAGE_TYPE_NAMES)
    expect(sniff.sniffImageType).toBe(content.sniffImageType)
    expect(sniff.isImageType).toBe(content.isImageType)
    for (const name of [
      'MAX_UPLOAD_BYTES',
      'MAX_FRAME_PIXELS',
      'MAX_TOTAL_PIXELS',
      'MAX_FRAMES',
      'MAX_SIDE',
      'UPLOADS_PER_DAY',
    ] as const) {
      expect(limits[name], name).toBe(content[name])
    }
  })

  test('are named in the refusals by the shared text', () => {
    const text = content.IMAGE_LIMIT_TEXT
    expect(new AssetTooLargeError().message).toContain(text.uploadSize)
    expect(new AssetTooWideOrTallError().message).toContain(text.side)
    expect(new AssetTooManyPixelsError().message).toContain(text.framePixels)
    expect(new AssetTooManyFramesError().message).toContain(text.frames)
    expect(new AssetTypeNotAllowedError().message).toContain(text.types)
    expect(new AssetNotAnImageError({ check: 'sniff' }).message).toContain(text.types)
  })
})
