import z from 'zod'

import { SpaceReadEntity } from '../../../entities/space'
import { SPACE_LIST_LIMIT, listSpaces } from '../../../services/space/query'
import { createTRPCRouter, publicProcedure } from '../../trpc'

// Readable without a session: the chooser lists the same spaces for everyone.
export const listSpacesProcedure = publicProcedure
  .output(z.array(SpaceReadEntity).max(SPACE_LIST_LIMIT))
  .query(async ({ ctx }) => {
    return ctx.runEffect(listSpaces())
  })

export const spaceRouter = createTRPCRouter({
  list: listSpacesProcedure,
})
