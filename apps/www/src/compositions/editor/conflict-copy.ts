/**
 * The saved copy a conflict hands back (#72), read as plain data: what a save that met it must be
 * compared with, built on, or copied from. No React, no store: `draft-store.ts` and the dialog both
 * read it.
 */
import { BODY_FORMAT, TITLE_MAX_LENGTH, isOpenableBody } from '@hux/content'

import { type SavedBodyLimits, isEmptyBody, jsonEqual, toSavedBody } from './saved-body'
import {
  NEW_DRAFT_FIELDS,
  SAVED_FIELDS,
  type SavedFieldName,
  type SavedFields,
  type SavedFieldsWithoutBody,
  diffFieldsWithoutBody,
} from './saved-fields'

/** The stored draft `draft.save` answers with a conflict: `DraftReadEntity`, as the page reads it. */
export interface SavedCopy extends SavedFieldsWithoutBody {
  id: string
  revision: number
  body: Record<string, unknown>[]
  bodyFormat: number
  coverAssetId: string | null
  media: string[]
  createdAt: Date
  updatedAt: Date
}

const isString = (value: unknown): value is string => typeof value === 'string'
const isStringArray = (value: unknown): value is string[] =>
  Array.isArray(value) && value.every(isString)
const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

/**
 * The saved copy a conflict stop holds (`DraftSaveStatus.conflict`), or `null` when it is not one:
 * the queue keeps it as `unknown`, so it is checked here, once, before anything reads it.
 */
export function readSavedCopy(value: unknown): SavedCopy | null {
  if (!isRecord(value)) return null
  const copy = value
  const valid =
    isString(copy.id) &&
    Number.isSafeInteger(copy.revision) &&
    (copy.type === 'post' || copy.type === 'article') &&
    isString(copy.title) &&
    isString(copy.subtitle) &&
    Array.isArray(copy.body) &&
    copy.body.every(isRecord) &&
    Number.isSafeInteger(copy.bodyFormat) &&
    (copy.spaceId === null || isString(copy.spaceId)) &&
    (copy.coverAssetId === null || isString(copy.coverAssetId)) &&
    isStringArray(copy.media) &&
    isStringArray(copy.tags) &&
    (copy.visibility === 'everyone' || copy.visibility === 'space') &&
    typeof copy.rewardsEnabled === 'boolean' &&
    copy.createdAt instanceof Date &&
    copy.updatedAt instanceof Date
  return valid ? (copy as unknown as SavedCopy) : null
}

/** Whether this editor can open the copy's body: the format it writes, and a shape it accepts. */
export function isCopyOpenable(copy: Pick<SavedCopy, 'body' | 'bodyFormat'>): boolean {
  return copy.bodyFormat === BODY_FORMAT && isOpenableBody(copy.body)
}

const FIELDS_WITHOUT_BODY = SAVED_FIELDS.filter(
  (name): name is Exclude<SavedFieldName, 'body'> => name !== 'body',
)

function setFromCopy<K extends Exclude<SavedFieldName, 'body'>>(
  target: SavedFieldsWithoutBody,
  name: K,
  copy: SavedCopy,
) {
  target[name] = copy[name]
}

/** The copy's saved fields other than the body: every name in `SAVED_FIELDS`, from the copy. */
export function fieldsOfCopy(copy: SavedCopy): SavedFieldsWithoutBody {
  const { body: _, ...defaults } = NEW_DRAFT_FIELDS
  const fields: SavedFieldsWithoutBody = { ...defaults, tags: [] }
  for (const name of FIELDS_WITHOUT_BODY) setFromCopy(fields, name, copy)
  fields.tags = [...copy.tags]
  return fields
}

/**
 * What the server holds, as a queue rebased on the copy confirms it: the copy's fields, and its
 * body in the form a save compares (`[]` when the body is past a limit, as a loaded copy's is).
 */
export function confirmedOfCopy(copy: SavedCopy, limits: SavedBodyLimits): SavedFields {
  const body = toSavedBody(copy.body, limits)
  return { ...fieldsOfCopy(copy), body: body.kind === 'body' ? body.value : [] }
}

/**
 * Whether this device's draft and the saved copy hold the same saved fields and the same body: a
 * conflict with nothing to choose between. A body the page cannot read (`undefined`) never matches.
 */
export function copyMatches(
  fields: SavedFieldsWithoutBody,
  body: unknown,
  copy: SavedCopy,
  limits: SavedBodyLimits,
): boolean {
  if (body === undefined) return false
  if (Object.keys(diffFieldsWithoutBody(fields, fieldsOfCopy(copy))).length > 0) return false
  const device = toSavedBody(body, limits)
  const saved = toSavedBody(copy.body, limits)
  if (device.kind !== 'body' || saved.kind !== 'body') return false
  return device.json === saved.json || jsonEqual(device.value, saved.value)
}

/** The node types an image is, in a stored body. */
const IMAGE_TYPES: ReadonlySet<unknown> = new Set(['img'])

/**
 * The nodes without their images, at every depth. An element left with no children by that (a
 * quote that held only an image) goes too, so the result is still a body the editor opens.
 */
export function withoutImages(nodes: readonly Record<string, unknown>[]): {
  nodes: Record<string, unknown>[]
  dropped: boolean
} {
  let dropped = false
  const walk = (list: readonly unknown[]): unknown[] => {
    const kept: unknown[] = []
    for (const node of list) {
      if (!isRecord(node)) {
        kept.push(node)
        continue
      }
      if (IMAGE_TYPES.has(node.type)) {
        dropped = true
        continue
      }
      if (!Array.isArray(node.children)) {
        kept.push(node)
        continue
      }
      const children = walk(node.children)
      if (children.length === 0 && node.children.length > 0) continue
      kept.push(children.length === node.children.length ? node : { ...node, children })
    }
    return kept
  }
  return { nodes: walk(nodes).filter(isRecord), dropped }
}

/** The prefix of a copied article's title, so the two rows of the drafts list differ. */
export const COPY_TITLE_PREFIX = 'Copy of '

/** "Copy of <title>" for an article with a title, cut to the title limit; otherwise the title. */
export function copyTitle(copy: Pick<SavedCopy, 'type' | 'title'>): string {
  if (copy.type !== 'article' || copy.title.trim().length === 0) return copy.title
  // The limit counts code points, as the database does.
  return [...`${COPY_TITLE_PREFIX}${copy.title}`].slice(0, TITLE_MAX_LENGTH).join('')
}

/** What "Keep both" saves as the new draft: the copy's text and options, no images. */
export interface KeptCopyFields extends SavedFieldsWithoutBody {
  body: Record<string, unknown>[]
}

/** Why "Keep both" is not offered for a copy. */
export type KeepBothUnavailable =
  /** The copy's body is one this editor cannot open: saving it again could lose what it holds */
  | 'unopenable'
  /** Without its images, the copy holds no text to keep */
  | 'no-text'

export type KeepBothOffer =
  | {
      offered: true
      fields: KeptCopyFields
      /** The copy holds an image (cover, gallery or in the body) that the new draft goes without */
      withoutImages: boolean
    }
  | { offered: false; reason: KeepBothUnavailable }

/** Whether "Keep both" can save the copy as a new draft, and what it would save. */
export function keepBothOffer(copy: SavedCopy): KeepBothOffer {
  if (!isCopyOpenable(copy)) return { offered: false, reason: 'unopenable' }
  const { nodes, dropped } = withoutImages(copy.body)
  const hasText =
    copy.title.trim().length > 0 || copy.subtitle.trim().length > 0 || !isEmptyBody(nodes)
  if (!hasText) return { offered: false, reason: 'no-text' }
  return {
    offered: true,
    fields: {
      ...fieldsOfCopy(copy),
      title: copyTitle(copy),
      body: nodes,
      coverAssetId: null,
      media: [],
    },
    withoutImages: dropped || copy.coverAssetId !== null || copy.media.length > 0,
  }
}
