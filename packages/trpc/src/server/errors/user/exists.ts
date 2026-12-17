import { Data } from 'effect'

import type { ErrorReason } from '../reasons'

export interface UserExistsArags {
  info: {
    label: 'email' | 'username'
    value: string
  }
}

export class UserExistsError extends Data.TaggedError('UserExistError')<UserExistsArags> {
  readonly reason: ErrorReason = 'user-exists'

  get message() {
    return `User with ${this.info.label} "${this.info.value}" already exists`
  }
}
