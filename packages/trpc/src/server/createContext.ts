import { FetchCreateContextFnOptions } from '@trpc/server/adapters/fetch'

import { Effect } from 'effect'

import { AuthMiddlewareDep } from '../services/injection'
import type { TRPCRuntime } from './createRuntime'

export interface TRPCUser {
  id: string
  email: string
  name: string
  image: string | null
}

export interface TRPCSession {
  expires: string
  user: TRPCUser
}

export type TRPCSessionFn = () => Promise<TRPCSession | null>

export interface CreateTRPCContextOptions extends FetchCreateContextFnOptions {
  runtime: TRPCRuntime
}

export interface CreateInnerTRPCContextOptions extends Partial<CreateTRPCContextOptions> {
  session: TRPCSession | null
  runtime: TRPCRuntime
}

export type ContextOuter = Awaited<ReturnType<Effect.Success<typeof createContext>>>
export type ContextInner = Awaited<ReturnType<Effect.Success<typeof createContextInner>>>
export type Context = ContextInner | ContextOuter

export const createContext = Effect.gen(function* () {
  const { auth } = yield* AuthMiddlewareDep
  const getContextInner = yield* createContextInner

  return async function createContext(opts: CreateTRPCContextOptions) {
    const session = await auth()
    const contextInner = await getContextInner({ ...opts, session })
    return {
      ...contextInner,
      info: opts.info,
      req: opts.req,
      res: { headers: opts.resHeaders },
      runtime: opts.runtime,
      session,
    }
  }
})

export const createContextInner = Effect.sync(() => {
  return async function createInnerContext(opts: CreateInnerTRPCContextOptions) {
    return Promise.resolve({
      info: opts.info,
      req: opts.req,
      res: { headers: opts.resHeaders },
      session: opts.session,
      runtime: opts.runtime,
    })
  }
})
