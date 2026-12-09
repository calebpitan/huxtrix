import { AccountRepository, DatabaseSession, UnitOfWork, UserRepository } from '@hux/datasource'

import { Context } from 'effect'

import type { TRPCSessionFn } from '../server/createContext'

export class AuthMiddlewareDep extends Context.Service<
  AuthMiddlewareDep,
  { auth: TRPCSessionFn }
>()('AuthMiddlewareDep') {}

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

export class UserUoWDep extends Context.Service<
  UserUoWDep,
  UnitOfWork<UserRepository<DatabaseSession>>
>()('UserUoWDep') {}
