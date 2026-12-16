import { ID } from '@hux/datasource'

import z from 'zod'

import { PublicUserReadEntity } from '../../../entities/user'
import { apiProcedure } from '../../../server/trpc'
import { queryUserByID, queryUserByUsername } from '../../../services/user/query'

// Both queries need no session. The output schema strips every key outside the public shape.

export const getUserByID = apiProcedure
  .input(z.object({ id: ID }))
  .output(PublicUserReadEntity)
  .query(async ({ ctx, input }) => {
    return ctx.runEffect(queryUserByID(input.id))
  })

export const getUserByUsername = apiProcedure
  .input(z.object({ username: z.string() }))
  .output(PublicUserReadEntity)
  .query(async ({ ctx, input }) => {
    return ctx.runEffect(queryUserByUsername(input.username))
  })
