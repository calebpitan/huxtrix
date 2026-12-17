import type { SavedBody } from './saved-body'

/**
 * The fields a draft save sends. Nothing else ever is: not the cover or the gallery (blob URLs
 * until #76 uploads them, and asset ids the editor must not overwrite), and never the schedule
 * time. A key that is not sent is not written, so the server keeps what it holds.
 */
export const SAVED_FIELDS = [
  'type',
  'title',
  'subtitle',
  'body',
  'spaceId',
  'tags',
  'visibility',
  'rewardsEnabled',
] as const

export type SavedFieldName = (typeof SAVED_FIELDS)[number]

export interface SavedFields {
  type: 'post' | 'article'
  title: string
  subtitle: string
  body: SavedBody
  spaceId: string | null
  tags: readonly string[]
  visibility: 'everyone' | 'space'
  rewardsEnabled: boolean
}

/** What one save changes: only `SAVED_FIELDS` keys, and never an `undefined` value. */
export type SaveChanges = Partial<SavedFields>

/** The fields of a draft that has never been stored, as the editor starts them. */
export const NEW_DRAFT_FIELDS: Readonly<SavedFields> = Object.freeze({
  type: 'article',
  title: '',
  subtitle: '',
  body: [],
  spaceId: null,
  tags: [],
  visibility: 'everyone',
  rewardsEnabled: true,
})

/** The fields other than the body, which is compared and measured on its own. */
export type SavedFieldsWithoutBody = Omit<SavedFields, 'body'>

const FIELDS_WITHOUT_BODY = SAVED_FIELDS.filter(
  (name): name is Exclude<SavedFieldName, 'body'> => name !== 'body',
)

function tagsEqual(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((tag, index) => tag === b[index])
}

function fieldEqual<K extends Exclude<SavedFieldName, 'body'>>(
  name: K,
  a: SavedFieldsWithoutBody,
  b: SavedFieldsWithoutBody,
): boolean {
  if (name === 'tags') return tagsEqual(a.tags, b.tags)
  return a[name] === b[name]
}

/**
 * The fields other than the body that differ between `current` and `confirmed`, each compared on
 * its own: `tags` by length and element, the others by `===`.
 */
export function diffFieldsWithoutBody(
  current: SavedFieldsWithoutBody,
  confirmed: SavedFieldsWithoutBody,
): SaveChanges {
  const changes: SaveChanges = {}
  for (const name of FIELDS_WITHOUT_BODY) {
    if (fieldEqual(name, current, confirmed)) continue
    copyField(changes, name, current)
  }
  return changes
}

/** Every field other than the body, as a first save sends them. */
export function allFieldsWithoutBody(current: SavedFieldsWithoutBody): SaveChanges {
  const changes: SaveChanges = {}
  for (const name of FIELDS_WITHOUT_BODY) copyField(changes, name, current)
  return changes
}

function copyField<K extends Exclude<SavedFieldName, 'body'>>(
  changes: SaveChanges,
  name: K,
  from: SavedFieldsWithoutBody,
) {
  changes[name] = from[name]
  if (name === 'tags') changes.tags = [...from.tags]
}

/**
 * True when a draft that has never been stored holds something worth creating it for: a title, a
 * subtitle, a tag, or a body that is not empty. A type, a space, or an option alone is not. #76
 * widens this to a body that holds an image.
 */
export function holdsContent(fields: SavedFieldsWithoutBody, bodyIsEmpty: boolean): boolean {
  return (
    fields.title.trim().length > 0 ||
    fields.subtitle.trim().length > 0 ||
    fields.tags.length > 0 ||
    !bodyIsEmpty
  )
}

/** `confirmed` with `changes` applied: what the server holds after a save of `changes`. */
export function applyChanges(confirmed: SavedFields, changes: SaveChanges): SavedFields {
  const next: SavedFields = { ...confirmed }
  for (const name of SAVED_FIELDS) setField(next, name, changes)
  return next
}

function setField<K extends SavedFieldName>(target: SavedFields, name: K, changes: SaveChanges) {
  const value = changes[name]
  if (value !== undefined) target[name] = value
}
