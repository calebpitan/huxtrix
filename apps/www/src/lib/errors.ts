/** The server-log id Next attaches to an error thrown on the server, if there is one. */
export function getErrorDigest(error: unknown) {
  if (error instanceof Error && 'digest' in error && typeof error.digest === 'string') {
    return error.digest
  }

  return null
}
