import { createTRPCRouter } from '../trpc'
import { assetRouter } from './asset/router'
import { draftRouter } from './draft/router'
import { spaceRouter } from './space/router'
import { tagRouter } from './tag/router'
import { userRouter } from './user/router'

export const appRouter = createTRPCRouter({
  asset: assetRouter,
  draft: draftRouter,
  space: spaceRouter,
  tag: tagRouter,
  user: userRouter,
})

export type AppRouter = typeof appRouter
