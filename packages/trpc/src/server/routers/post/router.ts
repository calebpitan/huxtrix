import { createTRPCRouter } from '../../trpc'
import { getPost } from './get'
import { publishPostProcedure } from './publish'

export const postRouter = createTRPCRouter({
  get: getPost,
  publish: publishPostProcedure,
})
