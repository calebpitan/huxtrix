import z from 'zod'

import { deleteDraftInput, deleteDraftUseCase } from '../../../usecases/draft/delete'
import { protectedProcedure } from '../../trpc'

// `draft-not-found` from delete means done: the draft is not the caller's now. Retry only on a
// network error or a 5xx.
export const deleteDraftProcedure = protectedProcedure
  .input(deleteDraftInput)
  .output(z.void())
  .mutation(async ({ ctx, input }) => {
    await ctx.runEffect(deleteDraftUseCase(ctx.session.user.id, input))
  })
