import { createTRPCRouter } from '../../trpc'
import { getPost } from './get'

export const postRouter = createTRPCRouter({
  get: getPost,
})
