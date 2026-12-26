import { ID, PostType } from '@hux/datasource'

import z from 'zod'

import { publishPostInput, publishPostUseCase } from '../../../usecases/post/publish'
import { protectedProcedure } from '../../trpc'

/** Where the published post is. The app builds its address from these with `Links.post`. */
export const PublishPostOutput = z.object({
  status: z.literal('published'),
  post: z.object({
    id: ID,
    type: z.enum([PostType.post, PostType.article]),
    slug: z.string().nullable(),
  }),
  username: z.string(),
})

/**
 * Publishes the caller's draft at the revision their page last confirmed, in one transaction.
 * Answers where the post is, also for a retry or a second press, or fails with
 * `UNPROCESSABLE_CONTENT post-not-publishable` and every problem in `data.problems`, `CONFLICT
 * publish-conflict`, or `NOT_FOUND draft-not-found`. The author is the session's user.
 */
export const publishPostProcedure = protectedProcedure
  .input(publishPostInput)
  .output(PublishPostOutput)
  .mutation(async ({ ctx, input }) => {
    return ctx.runEffect(publishPostUseCase(ctx.session.user.id, input))
  })
