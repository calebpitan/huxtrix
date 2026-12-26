import z from 'zod'

import { TagReadEntity } from '../../../entities/tag'
import { TAG_SUGGEST_LIMIT, suggestTags } from '../../../services/tag/query'
import { createTRPCRouter, publicProcedure } from '../../trpc'

/** The longest text `tag.suggest` accepts, before it is normalized. */
export const TAG_QUERY_MAX_LENGTH = 64

// Readable without a session: suggestions come from the public catalog.
export const suggestTagsProcedure = publicProcedure
  .input(z.object({ query: z.string().max(TAG_QUERY_MAX_LENGTH) }))
  .output(z.array(TagReadEntity).max(TAG_SUGGEST_LIMIT))
  .query(async ({ ctx, input }) => {
    return ctx.runEffect(suggestTags(input.query))
  })

export const tagRouter = createTRPCRouter({
  suggest: suggestTagsProcedure,
})
