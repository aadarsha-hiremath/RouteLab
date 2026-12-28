import { InputError, IntegrityError, isId } from './domain.ts'
import type { Pair, Project } from './domain.ts'

// Independent of the search index, predecessor chain, distances and exclusion keys.
// Input must be the current validated document, not the worker's copy.
export function verifyUnreachable(doc: Project, reported: unknown, closed?: Pair): void {
  if (closed !== undefined && (!Array.isArray(closed) || closed.length !== 2
    || !isId(closed[0]) || !isId(closed[1]))) throw new InputError('exclusion', 'passage')
  const neighbors = new Map(doc.rooms.map(id => [id, new Array<string>()]))
  let removed = false
  for (const { from, to } of doc.passages) {
    if (closed && ((from === closed[0] && to === closed[1]) || (from === closed[1] && to === closed[0]))) {
      removed = true
      continue
    }
    neighbors.get(from)!.push(to)
    neighbors.get(to)!.push(from)
  }
  if (closed && !removed) throw new InputError('exclusion', 'passage')
  const queue = [doc.entry]
  const reached = new Set(queue)
  for (let head = 0; head < queue.length; head++) {
    for (const next of neighbors.get(queue[head]!)!) {
      if (reached.has(next)) continue
      reached.add(next)
      queue.push(next)
    }
  }
  const expected = doc.rooms.filter(id => reached.has(id))
  if (reached.has(doc.objective) || !Array.isArray(reported) || reported.length !== expected.length
    || expected.some((id, i) => id !== reported[i])) {
    throw new IntegrityError('Invalid unreachable result')
  }
}
