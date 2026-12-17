import z from 'zod'

export type BaseEntity = Readonly<z.infer<typeof BaseEntity>>

export const BaseTimestampEntity = z.object({
  createdAt: z.date(),
  updatedAt: z.date(),
})

export const TimestampEntity = z.object({
  ...BaseTimestampEntity.shape,
  deletedAt: z.date().nullable(),
})

export const IDEntity = z.object({
  id: z.ulid(),
})

export const BaseEntity = z.object({
  ...IDEntity.shape,
  ...TimestampEntity.shape,
})

/**
 * An id as the app writes it: a ULID in upper case, as `ulid()` makes it. `z.ulid()` alone also
 * takes lower case, which would let one id be two rows (a draft saved at `01jf…` beside `01JF…`),
 * so every input that names a row is checked with this.
 */
export const ID = z.ulid().regex(/^[0-9A-Z]{26}$/, { message: 'An id is written in upper case' })
