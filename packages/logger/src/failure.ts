// What a failure line may say about an error. An error's message, a database error's `detail`,
// `where` and `hint`, and a failed query's statement and parameters can all hold what a person
// typed, so none of them is read. Class names, codes, constraint names and stack frames are,
// because code writes them, not people, and they are what whoever is on call needs.

/** The most errors described down one chain. */
const MAX_CHAIN = 6
/** The most frames kept from one stack, and the longest frame. */
const MAX_FRAMES = 8
const MAX_FRAME_LENGTH = 200

/** A code written by code: `ECONNREFUSED`, `40P01`, `INTERNAL_SERVER_ERROR`. */
const CODE_TOKEN = /^[A-Z0-9_]{1,40}$/
/** A class, constraint, table, column, routine or provider name. */
const IDENTIFIER = /^[A-Za-z_$][\w$]{0,63}$/
const FRAME = /^\s+at /

/**
 * The keys read from a plain object met down a chain, besides `err`, which the chain goes on
 * with. Auth.js stores an error's cause as `{ err, ...err.cause, ...extra }`, so that object also
 * holds the spread of a database error: `detail`, `where`, `hint`, and `query` and `parameters`
 * when postgres.js runs with `debug`. Only the keys named here are read.
 */
const PLAIN_OBJECT_KEYS = ['provider'] as const

export interface FailureLink {
  /** The class of the error, such as `DrizzleQueryError`; `Object` for a plain object */
  type: string
  /** How an Effect failure carried it: a typed failure, a defect, or an interruption */
  kind?: 'fail' | 'die' | 'interrupt'
  /** A short code token: a tRPC code, a SQLSTATE, a Node system error code */
  code?: string
  constraint?: string
  table?: string
  column?: string
  routine?: string
  /** The Auth.js provider id a sign-in error names */
  provider?: string
  frames?: string[]
}

/** A value to describe next, and how it was carried. */
export interface ChainStep {
  value: unknown
  kind?: FailureLink['kind']
}

export interface DescribeChainOptions {
  /** Keep up to 8 stack frames for each error */
  frames: boolean
  /**
   * More values an error leads to, besides its `cause`, such as the failures of an Effect cause
   * stored on it. A step may be a finished link, for what has no value of its own (an interrupt).
   */
  expand?: (value: object) => readonly (ChainStep | { link: FailureLink })[] | undefined
}

type Readable = Record<PropertyKey, unknown>

function isObject(value: unknown): value is Readable {
  return typeof value === 'object' && value !== null
}

/** A property, or `undefined` when reading it throws (a getter, a proxy). */
function read(value: Readable, key: PropertyKey): unknown {
  try {
    return value[key]
  } catch {
    return undefined
  }
}

function has(value: Readable, key: PropertyKey): boolean {
  try {
    return key in value
  } catch {
    return false
  }
}

function pick(value: Readable, key: string, rule: RegExp): string | undefined {
  const field = read(value, key)
  return typeof field === 'string' && rule.test(field) ? field : undefined
}

function isPlainObject(value: Readable): boolean {
  try {
    const prototype: unknown = Object.getPrototypeOf(value)
    return prototype === Object.prototype || prototype === null
  } catch {
    return false
  }
}

function typeOf(value: Readable): string {
  const constructor = read(value, 'constructor')
  let name: unknown
  if (typeof constructor === 'function') {
    try {
      name = constructor.name
    } catch {
      name = undefined
    }
  }
  return typeof name === 'string' && IDENTIFIER.test(name) ? name : 'Object'
}

/**
 * The frames of an error's stack, without its header. The header holds the message, which may
 * span lines, so the stack is cut right after the exact message text. A stack that does not hold
 * the message gives no frames rather than a guess.
 */
function framesOf(error: Readable): string[] | undefined {
  const stack = read(error, 'stack')
  if (typeof stack !== 'string') return undefined
  const messageValue = read(error, 'message')
  const message = typeof messageValue === 'string' ? messageValue : ''

  let rest: string
  if (message === '') {
    const end = stack.indexOf('\n')
    rest = end < 0 ? '' : stack.slice(end + 1)
  } else {
    const at = stack.indexOf(message)
    if (at < 0) return undefined
    rest = stack.slice(at + message.length)
  }

  return rest
    .split('\n')
    .filter((line) => FRAME.test(line))
    .slice(0, MAX_FRAMES)
    .map((line) => line.trim().slice(0, MAX_FRAME_LENGTH))
}

function describePlainObject(value: Readable, kind: FailureLink['kind']): FailureLink {
  const link: FailureLink = { type: 'Object' }
  if (kind !== undefined) link.kind = kind
  for (const key of PLAIN_OBJECT_KEYS) {
    const field = pick(value, key, IDENTIFIER)
    if (field !== undefined) link[key] = field
  }
  return link
}

function describeLink(
  value: Readable,
  kind: FailureLink['kind'],
  withFrames: boolean,
): FailureLink {
  const link: FailureLink = { type: typeOf(value) }
  if (kind !== undefined) link.kind = kind
  const code = pick(value, 'code', CODE_TOKEN)
  if (code !== undefined) link.code = code
  // A PostgresError names what refused the statement.
  const constraint = pick(value, 'constraint_name', IDENTIFIER)
  if (constraint !== undefined) link.constraint = constraint
  const table = pick(value, 'table_name', IDENTIFIER)
  if (table !== undefined) link.table = table
  const column = pick(value, 'column_name', IDENTIFIER)
  if (column !== undefined) link.column = column
  const routine = pick(value, 'routine', IDENTIFIER)
  if (routine !== undefined) link.routine = routine
  if (withFrames) {
    const frames = framesOf(value)
    if (frames !== undefined && frames.length > 0) link.frames = frames
  }
  return link
}

function expandSafely(
  expand: DescribeChainOptions['expand'],
  value: object,
): readonly (ChainStep | { link: FailureLink })[] {
  if (expand === undefined) return []
  try {
    return expand(value) ?? []
  } catch {
    return []
  }
}

/**
 * Each error down the chain of `error`, first to last: the error, what `expand` leads to, and
 * every `cause`. A plain object (the cause Auth.js stores) gives only the keys it is allowed to,
 * and the chain goes on with its `err`. At most 6 links; a chain that loops stops.
 *
 * Never a message, a statement, a parameter, a database `detail`, `where` or `hint`, or a stack
 * header.
 */
export function describeChain(error: unknown, options: DescribeChainOptions): FailureLink[] {
  const links: FailureLink[] = []
  const queue: ChainStep[] = [{ value: error }]
  const seen = new Set<unknown>()

  while (queue.length > 0 && links.length < MAX_CHAIN) {
    const next = queue.shift()
    if (next === undefined) break
    const { value, kind } = next

    if (!isObject(value)) {
      if (value !== undefined) links.push({ type: typeof value, ...(kind ? { kind } : {}) })
      continue
    }
    if (seen.has(value)) continue
    seen.add(value)

    if (isPlainObject(value)) {
      links.push(describePlainObject(value, kind))
      if (has(value, 'err')) queue.push({ value: read(value, 'err') })
      continue
    }

    links.push(describeLink(value, kind, options.frames))
    for (const step of expandSafely(options.expand, value)) {
      if ('link' in step) links.push(step.link)
      else queue.push(step)
    }
    if (has(value, 'cause')) queue.push({ value: read(value, 'cause') })
  }

  return links
}
