import type { SavedBody } from './saved-body'

/**
 * The fields a draft save sends, by the names `DraftChangesInput` uses. Nothing else ever is:
 * never the schedule time. A key that is not sent is not written, so the server keeps what it
 * holds. The cover and the gallery are sent as asset ids only: the session's projection
 * (`saved-images.ts`) gives an upload's asset once it is ready, and until then the cover it
 * replaces (or none) and a gallery without it, so a save never names an asset that is not usable.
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
  'coverAssetId',
  'media',
] as const

export type SavedFieldName = (typeof SAVED_FIELDS)[number]

export interface SavedFields {
  type: 'post' | 'article'
  title: string
  subtitle: string
  body: SavedBody
  spaceId: string | null
  tags: string[]
  visibility: 'everyone' | 'space'
  rewardsEnabled: boolean
  /** The cover's asset id, or `null` for none */
  coverAssetId: string | null
  /** The gallery's asset ids, in order */
  media: string[]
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
  coverAssetId: null,
  media: [],
})

/** The fields other than the body, which is compared and measured on its own. */
export type SavedFieldsWithoutBody = Omit<SavedFields, 'body'>

const FIELDS_WITHOUT_BODY = SAVED_FIELDS.filter(
  (name): name is Exclude<SavedFieldName, 'body'> => name !== 'body',
)

function listEqual(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((item, index) => item === b[index])
}

function fieldEqual<K extends Exclude<SavedFieldName, 'body'>>(
  name: K,
  a: SavedFieldsWithoutBody,
  b: SavedFieldsWithoutBody,
): boolean {
  if (name === 'tags') return listEqual(a.tags, b.tags)
  if (name === 'media') return listEqual(a.media, b.media)
  return a[name] === b[name]
}

/**
 * The fields other than the body that differ between `current` and `confirmed`, each compared on
 * its own: `tags` and `media` by length and element, the others by `===`.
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
  if (name === 'media') changes.media = [...from.media]
}

/**
 * True when a draft that has never been stored holds something worth creating it for: a title, a
 * subtitle, a tag, or a body that is not empty. A type, a space, or an option alone is not. An
 * image needs no rule here: adding one asks `ensureStored`, which stores the draft even empty, and
 * a first save never carries an image (the server refuses one that does).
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
