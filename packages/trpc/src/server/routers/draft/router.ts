import { createTRPCRouter } from '../../trpc'
import { getDraftProcedure, listDraftsProcedure } from './get'

export const draftRouter = createTRPCRouter({
  get: getDraftProcedure,
  list: listDraftsProcedure,
})
