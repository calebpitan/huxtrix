import { DRAFT_LIST_LIMIT, ID } from '@hux/datasource'

import z from 'zod'

import { DraftGetResult, DraftListItemReadEntity } from '../../../entities/draft'
import { getDraft, listDrafts } from '../../../services/draft/query'
import { protectedProcedure } from '../../trpc'

// The draft procedures take the author from the session and read nothing else from the request,
// so they work the same through an in-process caller.

export const getDraftProcedure = protectedProcedure
  .input(z.strictObject({ id: ID }))
  .output(DraftGetResult)
  .query(async ({ ctx, input }) => {
    return ctx.runEffect(getDraft(ctx.session.user.id, input.id))
  })

export const listDraftsProcedure = protectedProcedure
  .output(z.array(DraftListItemReadEntity).max(DRAFT_LIST_LIMIT))
  .query(async ({ ctx }) => {
    return ctx.runEffect(listDrafts(ctx.session.user.id))
  })
