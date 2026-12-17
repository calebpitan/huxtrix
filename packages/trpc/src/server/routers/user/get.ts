import { ID } from '@hux/datasource'

import z from 'zod'

import { PublicUserReadEntity } from '../../../entities/user'
import { publicProcedure } from '../../../server/trpc'
import { queryUserByID, queryUserByUsername } from '../../../services/user/query'

// Both queries need no session. The output schema strips every key outside the public shape.

export const getUserByID = publicProcedure
  .input(z.object({ id: ID }))
  .output(PublicUserReadEntity)
  .query(async ({ ctx, input }) => {
    return ctx.runEffect(queryUserByID(input.id))
  })

export const getUserByUsername = publicProcedure
  .input(z.object({ username: z.string() }))
  .output(PublicUserReadEntity)
  .query(async ({ ctx, input }) => {
    return ctx.runEffect(queryUserByUsername(input.username))
  })
