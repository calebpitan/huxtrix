import { AccountRepository, DatabaseSession, UserRepository } from '@hux/datasource'
import { LoggerLayer } from '@hux/logger/effect'

import { Context, Layer, ManagedRuntime } from 'effect'

import {
  AccountRepositoryDep,
  AuthMiddlewareDep,
  DatabaseDep,
  DatabaseSessionDep,
  UserRepositoryDep,
} from '../services/injection'
import type { TRPCSessionFn } from './createContext'

interface TRPCRuntimeOptions<F extends TRPCSessionFn = TRPCSessionFn> {
  /**
   * What each mutation opens its transaction on: the root database in the app. A transaction works
   * too, and each mutation then runs in a savepoint inside it.
   */
  database: DatabaseSession
  auth: F
}

/**
 * Builds the runtime shared by every request a handler serves. It holds nothing per request: the
 * database session each procedure runs on is provided per call by `createSessionContext`.
 */
export function createTRPCRuntime(options: TRPCRuntimeOptions) {
  const AppLayer = Layer.mergeAll(
    Layer.succeed(DatabaseDep, options.database),
    Layer.succeed(AuthMiddlewareDep, { auth: options.auth }),
    LoggerLayer,
  )

  return ManagedRuntime.make(AppLayer)
}

export type TRPCRuntime = ReturnType<typeof createTRPCRuntime>

/** The services a procedure gets for the session it runs on. */
export type SessionServices = DatabaseSessionDep | UserRepositoryDep | AccountRepositoryDep

/** Builds the session services on `session`: a mutation's transaction, or the root handle. */
export function createSessionContext(session: DatabaseSession): Context.Context<SessionServices> {
  const withSession = Context.make(DatabaseSessionDep, session)
  const withUsers = Context.add(withSession, UserRepositoryDep, new UserRepository(session))
  return Context.add(withUsers, AccountRepositoryDep, new AccountRepository(session))
}
