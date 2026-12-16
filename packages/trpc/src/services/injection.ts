import { AccountRepository, Database, DatabaseSession, UserRepository } from '@hux/datasource'

import { Context } from 'effect'

import type { TRPCSessionFn } from '../server/createContext'

export class AuthMiddlewareDep extends Context.Service<
  AuthMiddlewareDep,
  { auth: TRPCSessionFn }
>()('AuthMiddlewareDep') {}

/**
 * The root database handle. Only the procedure middleware reads it, to choose the session a
 * procedure runs on. Services and use cases read `DatabaseSessionDep`.
 */
export class DatabaseDep extends Context.Service<DatabaseDep, Database>()('DatabaseDep') {}

/** The session the current procedure runs on: a mutation's transaction, or the root handle. */
export class DatabaseSessionDep extends Context.Service<DatabaseSessionDep, DatabaseSession>()(
  'DatabaseSessionDep',
) {}

export class UserRepositoryDep extends Context.Service<
  UserRepositoryDep,
  UserRepository<DatabaseSession>
>()('UserRepositoryDep') {}

export class AccountRepositoryDep extends Context.Service<
  AccountRepositoryDep,
  AccountRepository<DatabaseSession>
>()('AccountRepositoryDep') {}
