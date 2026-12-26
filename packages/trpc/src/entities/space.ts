import { ID, SpaceEntity } from '@hux/datasource'

import z from 'zod'

export type SpaceReadEntity = z.infer<typeof SpaceReadEntity>

/**
 * Everything `space.list` sends about a space. It is the procedure's output schema, so any other
 * key is stripped. A field added here becomes public.
 */
export const SpaceReadEntity = z.object({
  id: ID,
  slug: z.string(),
  name: z.string(),
  description: z.string(),
})

export const SpaceReadEntityMapper = {
  fromAggregate: (space: SpaceEntity): SpaceReadEntity => {
    return SpaceReadEntity.parse({
      id: space.id,
      slug: space.slug,
      name: space.name,
      description: space.description,
    } satisfies z.input<typeof SpaceReadEntity>)
  },
}
