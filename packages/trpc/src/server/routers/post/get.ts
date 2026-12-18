import { PostReadEntity } from '../../../entities/post'
import { PostAddressInput, queryPublishedPost } from '../../../services/post/query'
import { publicProcedure } from '../../trpc'

/**
 * One published post, as the caller may see it. No session is needed; the viewer is read from
 * the session, never from input. Answers the post, `NOT_FOUND` (`user-not-found`,
 * `post-not-found`) or `FORBIDDEN` (`post-members-only`). The output schema strips every key
 * outside `PostReadEntity`.
 */
export const getPost = publicProcedure
  .input(PostAddressInput)
  .output(PostReadEntity)
  .query(({ ctx, input }) =>
    ctx.runEffect(queryPublishedPost(input, ctx.session?.user?.id ?? null)),
  )
