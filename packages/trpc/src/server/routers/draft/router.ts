import { createTRPCRouter } from '../../trpc'
import { getDraftProcedure, listDraftsProcedure } from './get'
import { saveDraftProcedure } from './save'

export const draftRouter = createTRPCRouter({
  get: getDraftProcedure,
  list: listDraftsProcedure,
  save: saveDraftProcedure,
})
