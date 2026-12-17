import type { ReadableBody } from '@hux/content'
import { ID, PostType, Visibility } from '@hux/datasource'

import z from 'zod'

import { PublicUserReadEntity } from './user'

/** A stored image a reader's page can draw. Never its asset id or its object key. */
export const ReadableImageEntity = z.object({
  url: z.string(),
  width: z.int().positive(),
  height: z.int().positive(),
  animated: z.boolean(),
})

export type ReadableImageEntity = z.infer<typeof ReadableImageEntity>

/**
 * One published post as a reader may see it: what `post.get` answers. It is the procedure's
 * output schema, so a key the mapper adds by mistake is stripped. Never in it: the draft id, the
 * body as stored, its plain text, the rewards flag, the space id, asset ids and keys, any email.
 */
export const PostReadEntity = z.object({
  id: ID,
  type: z.enum([PostType.post, PostType.article]),
  /** The article's address segment; null for a short post */
  slug: z.string().nullable(),
  title: z.string(),
  subtitle: z.string(),
  excerpt: z.string(),
  /**
   * Already reduced by `readableBody`: only the node types and keys a renderer reads. The schema
   * does not strip it (`z.custom` passes the value through as it is); it is safe because the
   * reducer builds every object afresh and copies no stored object, which the fuzz test checks.
   */
  body: z.custom<ReadableBody>(
    (value) => typeof value === 'object' && value !== null && 'status' in value,
  ),
  wordCount: z.int().min(0),
  /** An article's read time, or null for a short post or no words */
  readingMinutes: z.int().positive().nullable(),
  publishedAt: z.date(),
  visibility: z.enum([Visibility.everyone, Visibility.space]),
  author: PublicUserReadEntity,
  space: z.object({ name: z.string() }).nullable(),
  tags: z.array(z.string()),
  cover: ReadableImageEntity.nullable(),
  media: z.array(ReadableImageEntity),
})

export type PostReadEntity = z.infer<typeof PostReadEntity>
