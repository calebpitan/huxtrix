import {
  MEDIA_LIMIT,
  SUBTITLE_MAX_LENGTH,
  TAG_LIMIT,
  TITLE_MAX_LENGTH,
  normalizeTag,
} from '@hux/content'
import { BodyNodeVObject, ID, PostType, Visibility } from '@hux/datasource'

import z from 'zod'

import { cleanText, codePointLength } from './sanitize'

/** The largest revision Postgres's int4 column holds; a base above it is refused as input. */
export const REVISION_MAX = 2_147_483_647

/** The longest raw tag the input reads; `normalizeTag` cuts it to its own limit after. */
const RAW_TAG_MAX_LENGTH = 200

/**
 * Text cleaned with `cleanText`, then at most `max` code points, as `char_length` counts. The raw
 * text is bounded at four times the limit before cleaning, so cleaning never runs on a huge string.
 */
function cleanedText(max: number) {
  return z
    .string()
    .max(max * 4)
    .transform(cleanText)
    .refine((text) => codePointLength(text) <= max, {
      message: `Too long: at most ${max} characters`,
    })
}

/** Each tag normalized, empty ones and repeats dropped, in the author's order. */
const Tags = z
  .array(z.string().max(RAW_TAG_MAX_LENGTH))
  .max(TAG_LIMIT)
  .transform((tags) => [...new Set(tags.map((tag) => normalizeTag(cleanText(tag))))])
  .transform((tags) => tags.filter((tag) => tag !== ''))

const Media = z
  .array(ID)
  .max(MEDIA_LIMIT)
  .refine((ids) => new Set(ids).size === ids.length, { message: 'An image appears twice' })

/**
 * The fields a save changes. A key left out, or `undefined`, is not written. No key names the
 * author, the revision, the body format or the save id: those are the server's.
 */
export const DraftChangesInput = z.strictObject({
  type: z.enum([PostType.post, PostType.article]).optional(),
  title: cleanedText(TITLE_MAX_LENGTH).optional(),
  subtitle: cleanedText(SUBTITLE_MAX_LENGTH).optional(),
  // The shape only; the use case cleans and measures it, and refuses it with its own reasons.
  body: z.array(BodyNodeVObject).optional(),
  spaceId: ID.nullable().optional(),
  coverAssetId: ID.nullable().optional(),
  media: Media.optional(),
  tags: Tags.optional(),
  visibility: z.enum([Visibility.everyone, Visibility.space]).optional(),
  rewardsEnabled: z.boolean().optional(),
})

export const saveDraftInput = z.strictObject({
  /** The draft's ULID, made in the browser */
  id: ID,
  /** The revision the caller's copy is based on; 0 for a draft it has never seen stored */
  baseRevision: z.int().min(0).max(REVISION_MAX),
  /** A ULID per save; a retry sends the same one with the identical request */
  saveId: ID,
  changes: DraftChangesInput,
})

export type SaveDraftInput = z.output<typeof saveDraftInput>
