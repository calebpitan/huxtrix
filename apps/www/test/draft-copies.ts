import { IDBFactory, IDBKeyRange } from 'fake-indexeddb'

import {
  type CopyBackend,
  type CopyWrite,
  createDraftCopies,
} from '@/compositions/editor/draft-copies'
import { NEW_DRAFT_FIELDS, type SavedFieldsWithoutBody } from '@/compositions/editor/saved-fields'

/** A fresh in-memory IndexedDB: tests share nothing. */
export function memoryCopyBackend(): CopyBackend {
  return { factory: new IDBFactory(), keyRange: IDBKeyRange }
}

const { body: _body, ...NEW_FIELDS } = NEW_DRAFT_FIELDS

/** The fields of a new draft with `title`. */
export function fieldsWith(partial: Partial<SavedFieldsWithoutBody> = {}): SavedFieldsWithoutBody {
  return { ...NEW_FIELDS, tags: [], ...partial }
}

/** A body of one paragraph, as the save projects it. */
export function paragraphJson(text: string): string {
  return JSON.stringify([{ type: 'p', children: [{ text }] }])
}

export function copyWrite(draftId: string, partial: Partial<CopyWrite> = {}): CopyWrite {
  return {
    draftId,
    baseRevision: 0,
    writer: 'test-writer',
    fields: fieldsWith({ title: 'Copy' }),
    bodyJson: paragraphJson('Copied text'),
    pending: null,
    ...partial,
  }
}

function open(backend: CopyBackend): Promise<IDBDatabase> {
  // The module creates the store; opening through it first makes sure it exists.
  return createDraftCopies({ backend, userId: 'setup' })
    .read('01JFSETUP0000000000000000A')
    .then(
      () =>
        new Promise((resolve, reject) => {
          const request = backend.factory.open('hux-drafts', 1)
          request.onsuccess = () => {
            resolve(request.result)
          }
          request.onerror = () => {
            reject(request.error ?? new Error('open failed'))
          }
        }),
    )
}

/** Stores `value` as it is, under its own `[userId, draftId]`: a copy another page wrote. */
export async function putRawCopy(backend: CopyBackend, value: Record<string, unknown>) {
  const db = await open(backend)
  await new Promise<void>((resolve, reject) => {
    const transaction = db.transaction('copies', 'readwrite')
    transaction.objectStore('copies').put(value)
    transaction.oncomplete = () => {
      resolve()
    }
    transaction.onerror = () => {
      reject(transaction.error ?? new Error('put failed'))
    }
  })
  db.close()
}

/** Every stored value, as it is. */
export async function rawCopies(backend: CopyBackend): Promise<unknown[]> {
  const db = await open(backend)
  const values = await new Promise<unknown[]>((resolve, reject) => {
    const request = db.transaction('copies', 'readonly').objectStore('copies').getAll()
    request.onsuccess = () => {
      resolve(request.result)
    }
    request.onerror = () => {
      reject(request.error ?? new Error('getAll failed'))
    }
  })
  db.close()
  return values
}
