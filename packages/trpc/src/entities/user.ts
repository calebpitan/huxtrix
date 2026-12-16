import {
  AccountSSOProvider,
  AccountType,
  EmailVObject,
  NameVObject,
  SocialTypes,
  SocialsVObject,
  UserDict,
  UserEntity,
  socialsToEntries,
} from '@hux/datasource'

import z from 'zod'

import { BaseReadEntity } from './base'

export type UserSocials = Array<{ name: SocialTypes; url: string }>

export type PublicUserReadInput = z.input<typeof PublicUserReadEntity>
export type UserReadInput = z.input<typeof UserReadEntity>

export type PublicUserReadEntity = z.infer<typeof PublicUserReadEntity>
export type UserReadEntity = z.infer<typeof UserReadEntity> & Record<string, unknown>

/**
 * Everything a public response may hold about a user. A field added here becomes public.
 *
 * The public user queries declare this as their tRPC output schema, which strips every other key,
 * so the email address and the linked accounts in {@link UserReadEntity} never reach them.
 */
export const PublicUserReadEntity = z.object({
  ...BaseReadEntity.shape,
  avatar: z.url().nullable(),
  names: NameVObject.transform((o) => ({
    ...o,
    name: `${o.first}${o.last ? ' ' : ''}${o.last}`,
  })),
  socials: z.array(SocialsVObject),
  summary: z.string(),
  username: z.string().nullable(),
})

export const UserReadEntity = z.object({
  ...PublicUserReadEntity.shape,
  email: EmailVObject,
  accounts: z
    .object({
      provider: z.enum(Object.values(AccountSSOProvider)),
      type: z.enum(Object.values(AccountType)),
    })
    .array()
    .optional(),
})

export const UserReadEntityMapper = {
  publicFromAggregate: (agg: UserEntity): PublicUserReadEntity => {
    return PublicUserReadEntity.parse({
      id: agg.id,
      avatar: agg.avatar,
      names: agg.name,
      socials: agg.socials as UserSocials,
      summary: agg.summary,
      username: agg.username,
      createdAt: agg.createdAt,
      updatedAt: agg.updatedAt,
    } satisfies PublicUserReadInput)
  },

  publicFromDict: (dict: UserDict): PublicUserReadEntity => {
    return PublicUserReadEntity.parse({
      id: dict.id,
      avatar: dict.image,
      names: {
        first: dict.givenName,
        last: dict.familyName,
      },
      socials: socialsToEntries(dict.socials),
      summary: dict.summary,
      username: dict.username,
      createdAt: dict.createdAt,
      updatedAt: dict.updatedAt,
    } satisfies PublicUserReadInput)
  },

  fromAggregate: (agg: UserEntity): UserReadEntity => {
    return UserReadEntity.parse({
      ...UserReadEntityMapper.publicFromAggregate(agg),
      email: agg.email,
      accounts: agg.accounts?.map((a) => ({ provider: a.provider.name, type: a.type })),
    } satisfies UserReadInput)
  },

  fromDict: (dict: UserDict): UserReadEntity => {
    return UserReadEntity.parse({
      ...UserReadEntityMapper.publicFromDict(dict),
      email: {
        address: dict.email,
        verified: dict.emailVerified !== null,
        verifiedAt: dict.emailVerified,
      },
      accounts: dict.accounts?.map((a) => ({ provider: a.provider, type: a.type })),
    } satisfies UserReadInput)
  },
}
