import { TagEntity } from '@hux/datasource'

import z from 'zod'

export type TagReadEntity = z.infer<typeof TagReadEntity>

/**
 * Everything `tag.suggest` sends about a tag. Tags are addressed by slug, so the id stays on the
 * server. A field added here becomes public.
 */
export const TagReadEntity = z.object({
  slug: z.string(),
  name: z.string(),
})

export const TagReadEntityMapper = {
  fromAggregate: (tag: TagEntity): TagReadEntity => {
    return TagReadEntity.parse({
      slug: tag.slug,
      name: tag.name,
    } satisfies z.input<typeof TagReadEntity>)
  },
}
