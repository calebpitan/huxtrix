import { afterEach, describe, expect, test, vi } from 'vitest'

import { STORAGE_VARIABLES, StorageConfigError, readStorageConfig } from './storage'

const endpointOf = (account: string) => `https://${account}.r2.example`

const FULL = {
  R2_ACCOUNT_ID: 'acct',
  R2_ACCESS_KEY_ID: 'key-id',
  R2_SECRET_ACCESS_KEY: 'secret-value-123',
  R2_UPLOADS_BUCKET: 'uploads-preview',
  R2_IMAGES_BUCKET: 'images-preview',
  IMAGES_BASE_URL: 'https://images.example.test',
}

describe('readStorageConfig', () => {
  test('with none set, there is no storage', () => {
    expect(readStorageConfig({}, endpointOf)).toBeNull()
    expect(readStorageConfig({ R2_ACCOUNT_ID: ' ' }, endpointOf)).toBeNull()
  })

  test('with all set, builds the R2 configuration', () => {
    expect(readStorageConfig(FULL, endpointOf)).toEqual({
      endpoint: 'https://acct.r2.example',
      region: 'auto',
      accessKeyId: 'key-id',
      secretAccessKey: 'secret-value-123',
      uploadsBucket: 'uploads-preview',
      imagesBucket: 'images-preview',
      imagesBaseUrl: 'https://images.example.test',
    })
    expect(
      readStorageConfig({ ...FULL, R2_ENDPOINT: 'http://127.0.0.1:7070' }, endpointOf)?.endpoint,
    ).toBe('http://127.0.0.1:7070')
  })

  test('a partial set names the missing variables, never a value', () => {
    const partial = { ...FULL, R2_IMAGES_BUCKET: undefined, IMAGES_BASE_URL: '' }

    let error: unknown
    try {
      readStorageConfig(partial, endpointOf)
    } catch (caught) {
      error = caught
    }

    expect(error).toBeInstanceOf(StorageConfigError)
    const message = (error as Error).message
    expect(message).toBe(
      'Object storage is partly configured. Missing: R2_IMAGES_BUCKET, IMAGES_BASE_URL',
    )
    for (const value of Object.values(FULL)) expect(message).not.toContain(value)
    expect(STORAGE_VARIABLES).toHaveLength(6)
  })
})

describe('storageConfig, read at import', () => {
  afterEach(() => {
    vi.unstubAllEnvs()
    vi.resetModules()
  })

  const importWith = async (env: Record<string, string>) => {
    for (const name of STORAGE_VARIABLES) vi.stubEnv(name, env[name] ?? '')
    vi.resetModules()
    return import('./storage')
  }

  test('a partial set throws at the import, naming what is missing, never a value', async () => {
    const { IMAGES_BASE_URL: _missing, ...partial } = FULL

    const error: unknown = await importWith(partial).catch((caught: unknown) => caught)

    expect(error).toBeInstanceOf(Error)
    expect((error as Error).name).toBe('StorageConfigError')
    const message = (error as Error).message
    expect(message).toBe('Object storage is partly configured. Missing: IMAGES_BASE_URL')
    for (const value of Object.values(FULL)) expect(message).not.toContain(value)
  })

  test('with none set, the import gives no configuration', async () => {
    expect((await importWith({})).storageConfig).toBeNull()
  })

  test('with all set, the import gives the configuration', async () => {
    expect((await importWith(FULL)).storageConfig).toMatchObject({ imagesBucket: 'images-preview' })
  })
})
