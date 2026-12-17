import { createTRPCRouter } from '../../trpc'
import { deleteDraftProcedure } from './delete'
import { getDraftProcedure, listDraftsProcedure } from './get'
import { saveDraftProcedure } from './save'

export const draftRouter = createTRPCRouter({
  get: getDraftProcedure,
  list: listDraftsProcedure,
  save: saveDraftProcedure,
  delete: deleteDraftProcedure,
})
