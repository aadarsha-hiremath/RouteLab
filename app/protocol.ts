import { comparePassages, IntegrityError, isId, pairKey } from '../src/domain.ts'
import type { Project, Passage } from '../src/domain.ts'
import type { Summary, Row } from '../src/resilience.ts'
import type { Found, Result } from '../src/search.ts'
import { verifyUnreachable } from '../src/reachability.ts'

export type Job = { version: 1; id: number; revision: number; entry: string; objective: string }
  & ({ op: 'summary' } | { op: 'detail'; key: string })
export type Request = Job & { bytes: Uint8Array }
export type Reply = Job & ({ result: Summary | Result } | { error: 'integrity' | 'resource' })
export const keyOf = (p: Passage) => pairKey(p.from, p.to)
export const kinds = ['disconnected', 'longer', 'equal', 'intact'] as const

export function requireValid(ok: unknown): asserts ok {
  if (!ok) throw new IntegrityError('Invalid calculation')
}

// Only structured-clone values enter here. Check exact fields, including variant boundaries.
function fields(value: unknown, names: string): void {
  requireValid(value && typeof value === 'object' && !Array.isArray(value))
  const allowed = names.split(' ')
  requireValid(Object.keys(value).length === allowed.length && allowed.every(k => Object.hasOwn(value, k)))
}

function list(value: unknown, max: number): asserts value is unknown[] {
  requireValid(Array.isArray(value) && value.length <= max && Object.keys(value).length === value.length)
}

export function checkEnvelope(job: Job, extra: string) {
  fields(job, 'version id revision entry objective op ' + (job?.op === 'detail' ? 'key ' : '') + extra)
  requireValid(job.version === 1 && Number.isSafeInteger(job.id) && job.id > 0
    && Number.isSafeInteger(job.revision) && job.revision >= 0 && isId(job.entry)
    && isId(job.objective) && job.entry !== job.objective)
  requireValid(job.op === 'summary' || (job.op === 'detail' && typeof job.key === 'string' && job.key.length <= 65))
}

function checkPath(doc: Project, path: Found, edges: Map<string, Passage>, excluded?: string) {
  fields(path, 'status path cost')
  list(path.path, doc.rooms.length)
  requireValid(path.status === 'found' && path.path[0] === doc.entry && path.path.at(-1) === doc.objective)
  const keys = new Set<string>()
  let sum = 0
  for (let i = 1; i < path.path.length; i++) {
    const id = path.path[i]
    requireValid(isId(id))
    const key = pairKey(path.path[i-1]!, id)
    const edge = edges.get(key)
    requireValid(edge && key !== excluded)
    keys.add(key)
    sum += edge.cost
  }
  requireValid(new Set(path.path).size === path.path.length && sum === path.cost && Number.isSafeInteger(sum))
  return keys
}

function checkRows(doc: Project, result: Extract<Summary,{status:'complete'}>, edges: Map<string, Passage>) {
  fields(result, 'status baseline rows')
  const used = checkPath(doc, result.baseline, edges)
  list(result.rows, edges.size)
  requireValid(result.rows.length === edges.size)
  let previous: Row | undefined
  for (const row of result.rows) {
    const disconnected = row.outcome === 'disconnected'
    fields(row, disconnected ? 'passage outcome' : 'passage outcome cost delta')
    const p = row.passage
    fields(p, 'from to cost')
    requireValid(isId(p.from) && isId(p.to) && p.from < p.to)
    const key = keyOf(p)
    requireValid(edges.get(key)?.cost === p.cost && edges.delete(key))
    requireValid((row.outcome === 'intact') === !used.has(key))
    const rank = kinds.indexOf(row.outcome)
    requireValid(rank >= 0)
    if (row.outcome !== 'disconnected') {
      requireValid(Number.isSafeInteger(row.cost) && row.cost <= (doc.rooms.length - 1) * 999_999_999
        && Number.isSafeInteger(row.delta) && row.delta === row.cost - result.baseline.cost
        && (row.outcome === 'longer' ? row.delta > 0 : row.delta === 0))
    }
    if (previous) {
      const delta = previous.outcome === 'longer' && row.outcome === 'longer' ? previous.delta - row.delta : 0
      requireValid((rank - kinds.indexOf(previous.outcome) || delta || comparePassages(p, previous.passage)) > 0)
    }
    previous = row
  }
}

export function verifyReply(job: Job, doc: Project, data: unknown, selected?: Row) {
  const msg = data as Reply
  checkEnvelope(msg, Object.hasOwn(msg, 'error') ? 'error' : 'result')
  requireValid(job.id === msg.id && job.revision === msg.revision && job.entry === msg.entry
    && job.objective === msg.objective && job.op === msg.op
    && (job.op !== 'detail' || (msg.op === 'detail' && msg.key === job.key)))
  if ('error' in msg) {
    requireValid(msg.error === 'resource')
    return 'resource'
  }
  const result = msg.result
  const edges = new Map(doc.passages.map(p => [keyOf(p), p]))
  if (job.op === 'summary') {
    if (result.status === 'no-baseline') {
      fields(result, 'status reachable')
      list(result.reachable, doc.rooms.length)
      verifyUnreachable(doc, result.reachable)
    } else {
      requireValid(result.status === 'complete')
      checkRows(doc, result, edges)
    }
  } else {
    requireValid(selected && keyOf(selected.passage) === job.key)
    if (selected.outcome === 'disconnected') {
      fields(result, 'status reachable')
      requireValid(result.status === 'unreachable')
      list(result.reachable, doc.rooms.length)
      verifyUnreachable(doc, result.reachable, [selected.passage.from, selected.passage.to])
    } else {
      requireValid(result.status === 'found' && result.cost === selected.cost)
      checkPath(doc, result, edges, job.key)
    }
  }
  return result
}
