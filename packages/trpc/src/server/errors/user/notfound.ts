import { Data } from 'effect'

import type { ErrorReason } from '../reasons'

export interface UserNotFoundArags {
  info: {
    label: 'id' | 'email' | 'username'
    value: string
  }
}

export class UserNotFoundError extends Data.TaggedError('UserNotFoundError')<UserNotFoundArags> {
  readonly reason: ErrorReason = 'user-not-found'

  get message() {
    return `User with ${this.info.label} "${this.info.value}" not found`
  }
}
