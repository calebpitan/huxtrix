import { ID } from '@hux/datasource'

import z from 'zod'

import { DraftReadEntity } from '../../../entities/draft'
import { saveDraftInput } from '../../../usecases/draft/input'
import { saveDraftUseCase } from '../../../usecases/draft/save'
import { protectedProcedure } from '../../trpc'

/**
 * What a save answers. A conflict is an answer, not an error: the save wrote nothing, and `draft`
 * is the stored copy the editor shows beside the author's.
 */
export const SaveDraftOutput = z.discriminatedUnion('status', [
  z.object({
    status: z.literal('saved'),
    id: ID,
    revision: z.int().min(1),
    savedAt: z.date(),
  }),
  z.object({ status: z.literal('conflict'), draft: DraftReadEntity }),
])

// An autosave runs every few seconds per open editor, so its success line is debug: production
// writes nothing for it. A failed save still writes its warning or error line.
export const saveDraftProcedure = protectedProcedure
  .meta({ completedLog: 'debug' })
  .input(saveDraftInput)
  .output(SaveDraftOutput)
  .mutation(async ({ ctx, input }) => {
    return ctx.runEffect(saveDraftUseCase(ctx.session.user.id, input))
  })
