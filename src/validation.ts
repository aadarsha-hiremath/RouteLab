import { checkWork, compare, comparePassages, InputError, isId, limits, pairKey } from './domain.ts'
import type { Passage, Project } from './domain.ts'

export interface Locations {
  rooms: number[]
  passages: number[]
  title?: number
  entry?: number
  objective?: number
}

// Accept data records only. In particular, missing fields cannot come from a prototype.
function record(value: unknown, allowed: readonly string[], field: string, line?: number): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)
    || ![Object.prototype, null].includes(Object.getPrototypeOf(value))) {
    throw new InputError('format', field, line)
  }
  const result: Record<string, unknown> = Object.create(null)
  for (const key of Reflect.ownKeys(value)) {
    const descriptor = Object.getOwnPropertyDescriptor(value, key)
    if (typeof key !== 'string' || !allowed.includes(key) || !descriptor || !('value' in descriptor)) {
      throw new InputError('format', field, line)
    }
    result[key] = descriptor.value
  }
  return result
}

function list(value: unknown, field: string, max: number): unknown[] {
  if (!Array.isArray(value)) throw new InputError('format', field)
  if (value.length > max) throw new InputError('size', field)
  if (Reflect.ownKeys(value).length !== value.length + 1) throw new InputError('format', field)
  for (let i = 0; i < value.length; i++) {
    const item = Object.getOwnPropertyDescriptor(value, i)
    if (!item || !('value' in item)) throw new InputError('format', field)
  }
  return value
}

function id(value: unknown, field: string, line?: number): string {
  if (!isId(value)) throw new InputError('identifier', field, line)
  return value
}

export function validateProject(input: unknown, lines?: Locations): Project {
  const data = record(input, ['rooms', 'passages', 'title', 'entry', 'objective'], 'project')
  const rooms = list(data.rooms, 'rooms', limits.rooms)
  const passages = list(data.passages, 'passages', limits.passages)
  checkWork(rooms.length, passages.length)
  const title = data.title
  if ('title' in data && (typeof title !== 'string' || !/^[ -~]{1,80}$/.test(title)
    || title.startsWith(' ') || title.endsWith(' '))) {
    throw new InputError('format', 'title', lines?.title)
  }

  const roomLines = new Map<string, number | undefined>()
  for (let i = 0; i < rooms.length; i++) {
    const line = lines?.rooms[i]
    const name = id(rooms[i], 'room', line)
    if (roomLines.has(name)) throw new InputError('duplicate', 'room', line, roomLines.get(name))
    roomLines.set(name, line)
  }
  function reference(raw: unknown, field: string, line?: number) {
    const name = id(raw, field, line)
    if (!roomLines.has(name)) throw new InputError('reference', field, line)
    return name
  }

  const seen = new Map<string, number | undefined>()
  const edges: Passage[] = []
  for (let i = 0; i < passages.length; i++) {
    const line = lines?.passages[i]
    const edge = record(passages[i], ['from', 'to', 'cost'], 'passage', line)
    const a = reference(edge.from, 'from', line)
    const b = reference(edge.to, 'to', line)
    if (a === b) throw new InputError('loop', 'passage', line)
    const key = pairKey(a, b)
    if (seen.has(key)) throw new InputError('duplicate', 'passage', line, seen.get(key))
    seen.set(key, line)
    const cost = edge.cost
    if (typeof cost !== 'number' || !Number.isSafeInteger(cost) || cost < 1 || cost > limits.cost) {
      throw new InputError('cost', 'cost', line)
    }
    edges.push(Object.freeze({ from: a < b ? a : b, to: a < b ? b : a, cost }))
  }
  if (!('entry' in data)) throw new InputError('missing', 'entry')
  if (!('objective' in data)) throw new InputError('missing', 'objective')
  const entry = reference(data.entry, 'entry', lines?.entry)
  const objective = reference(data.objective, 'objective', lines?.objective)
  if (entry === objective) throw new InputError('endpoints', 'objective', lines?.objective)
  return Object.freeze({
    rooms: Object.freeze([...roomLines.keys()].sort(compare)),
    passages: Object.freeze(edges.sort(comparePassages)),
    entry, objective,
    ...(typeof title === 'string' ? { title } : {}),
  })
}
