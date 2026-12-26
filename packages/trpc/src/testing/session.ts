import type { TRPCSession, TRPCSessionFn, TRPCUser } from '../server/createContext'

/** Far enough ahead that no test sees the session expire, and fixed so results do not vary. */
const SESSION_EXPIRES = '2099-01-01T00:00:00.000Z'

export interface TestSessionUser {
  id: string
  email: string
  name?: string
  image?: string | null
}

/** A signed-in session for `user`, shaped like the one `auth()` returns. */
export function testSession(user: TestSessionUser, expires: string = SESSION_EXPIRES): TRPCSession {
  const sessionUser: TRPCUser = {
    id: user.id,
    email: user.email,
    name: user.name ?? '',
    image: user.image ?? null,
  }

  return { expires, user: sessionUser }
}

/** An `auth` function that always answers with `session`; `null` is signed out. */
export function testAuth(session: TRPCSession | null): TRPCSessionFn {
  return () => Promise.resolve(session)
}
