import { Cause, Layer, type LogLevel, Logger, References } from 'effect'

import { captureEffectCallsite, emitLog } from './node.js'
import type { LogFields } from './types.js'

function formatMessage(message: unknown): string {
  if (typeof message === 'string') return message
  if (typeof message === 'number' || typeof message === 'boolean' || message == null)
    return String(message)
  if (Array.isArray(message)) return message.map((part) => formatMessage(part)).join(' ')
  try {
    return JSON.stringify(message)
  } catch {
    // eslint-disable-next-line @typescript-eslint/no-base-to-string
    return String(message)
  }
}

function toLevel(level: LogLevel.LogLevel): 'debug' | 'info' | 'warn' | 'error' | undefined {
  switch (level) {
    case 'All':
    case 'Trace':
    case 'Debug':
      return 'debug'
    case 'Info':
      return 'info'
    case 'Warn':
      return 'warn'
    case 'Error':
    case 'Fatal':
      return 'error'
    default:
      return undefined
  }
}

const effectLogger = Logger.make((options) => {
  const level = toLevel(options.logLevel)
  if (!level) return

  const fields: LogFields = { fiberId: `#${options.fiber.id}` }
  const annotations = options.fiber.getRef(References.CurrentLogAnnotations)
  for (const [key, value] of Object.entries(annotations)) {
    fields[key] = value
  }
  const spans = options.fiber.getRef(References.CurrentLogSpans).map(([label]) => label)
  if (spans.length > 0) fields.spans = spans

  const cause = options.cause.reasons.length === 0 ? undefined : Cause.pretty(options.cause)
  emitLog(level, formatMessage(options.message), cause, fields, captureEffectCallsite())
})

const minimum: LogLevel.LogLevel = process.env.NODE_ENV === 'development' ? 'Debug' : 'Info'

export const LoggerLayer: Layer.Layer<never> = Layer.mergeAll(
  Layer.succeed(References.MinimumLogLevel, minimum),
  Logger.layer([effectLogger]),
)
