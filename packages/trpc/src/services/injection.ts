import { AccountRepository, DatabaseSession, UserRepository } from '@hux/datasource'

import { Context } from 'effect'

import type { TRPCSessionFn } from '../server/createContext'

export class AuthMiddlewareDep extends Context.Service<
  AuthMiddlewareDep,
  { auth: TRPCSessionFn }
>()('AuthMiddlewareDep') {}

/**
 * The handle procedures start from: the root database in the app. Anything that can open a
 * transaction works; on a transaction, a mutation's own transaction becomes a savepoint. Only the
 * procedure middleware reads it. Services and use cases read `DatabaseSessionDep`.
 */
export class DatabaseDep extends Context.Service<DatabaseDep, DatabaseSession>()(
  'DatabaseDep',
) {}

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
