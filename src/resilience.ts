import { comparePassages, IntegrityError } from './domain.ts'
import type { Pair, Passage } from './domain.ts'
import type { Graph } from './graph.ts'
import { verifyUnreachable } from './reachability.ts'
import { search } from './search.ts'
import type { Counters, Found, Result } from './search.ts'

export type Row = Readonly<
  | { passage: Passage; outcome: 'disconnected' }
  | { passage: Passage; outcome: 'longer' | 'equal' | 'intact'; cost: number; delta: number }
>
export type Summary =
  | Readonly<{ status: 'no-baseline'; reachable: readonly string[] }>
  | Readonly<{ status: 'complete'; baseline: Found; rows: readonly Row[] }>

const rank = { disconnected: 0, longer: 1, equal: 2, intact: 3 }

function compareRows(a: Row, b: Row): number {
  const difference = rank[a.outcome] - rank[b.outcome]
  if (difference) return difference
  if (a.outcome === 'longer' && b.outcome === 'longer' && a.delta !== b.delta) {
    return b.delta - a.delta
  }
  return comparePassages(a.passage, b.passage)
}

export function summarize(graph: Graph, counters?: Counters): Summary {
  const baseline = search(graph, undefined, counters)
  if (baseline.status === 'unreachable') {
    verifyUnreachable(graph.project, baseline.reachable)
    return Object.freeze({ status: 'no-baseline', reachable: baseline.reachable })
  }
  const selected = new Set<Passage>()
  for (let i = 1; i < baseline.path.length; i++) {
    selected.add(graph.edgeBetween(baseline.path[i - 1]!, baseline.path[i]!))
  }
  // Off-path removal preserves this witness and cannot create a cheaper path.
  const rows = graph.project.passages.map((passage): Row => {
    if (!selected.has(passage)) {
      return Object.freeze({ passage, outcome: 'intact', cost: baseline.cost, delta: 0 })
    }
    const result = search(graph, [passage.from, passage.to], counters)
    if (result.status === 'unreachable') return Object.freeze({ passage, outcome: 'disconnected' })
    const delta = result.cost - baseline.cost
    if (!Number.isSafeInteger(delta) || delta < 0) throw new IntegrityError('Invalid detour cost')
    return Object.freeze({ passage, outcome: delta === 0 ? 'equal' : 'longer', cost: result.cost, delta })
  })
  return Object.freeze({ status: 'complete', baseline, rows: Object.freeze(rows.sort(compareRows)) })
}

/** Call with the same snapshot that produced the summary. No cache of earlier details. */
export function explain(graph: Graph, summary: Summary, closed: Pair, counters?: Counters): Result {
  const passage = graph.resolve(closed)
  if (summary.status !== 'complete') throw new IntegrityError('No baseline to compare')
  const row = summary.rows.find(item => item.passage === passage)
  if (!row) throw new IntegrityError('Missing row or different graph snapshot')
  if (row.outcome === 'intact') return summary.baseline
  const result = search(graph, closed, counters)
  if (result.status === 'unreachable') {
    if (row.outcome !== 'disconnected') throw new IntegrityError('Unexpected disconnection')
    verifyUnreachable(graph.project, result.reachable, closed)
  } else if (row.outcome === 'disconnected' || result.cost !== row.cost) {
    throw new IntegrityError('Replacement disagrees with summary')
  }
  return result
}
