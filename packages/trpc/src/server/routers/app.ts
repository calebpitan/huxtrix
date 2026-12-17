import { createTRPCRouter } from '../trpc'
import { postRouter } from './post/router'
import { spaceRouter } from './space/router'
import { tagRouter } from './tag/router'
import { userRouter } from './user/router'

export const appRouter = createTRPCRouter({
  post: postRouter,
  space: spaceRouter,
  tag: tagRouter,
  user: userRouter,
})

export type AppRouter = typeof appRouter
