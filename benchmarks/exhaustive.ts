import type { Graph } from '../src/graph.ts'
import type { Summary, Row } from '../src/resilience.ts'
import { search } from '../src/search.ts'
import type { Counters } from '../src/search.ts'
import { verifyUnreachable } from '../src/reachability.ts'

// Performance control only. The separate test oracle never imports this module.
export function exhaustive(graph: Graph, counters?: Counters): Summary {
  const baseline = search(graph, undefined, counters)
  if (baseline.status === 'unreachable') {
    verifyUnreachable(graph.project, baseline.reachable)
    return Object.freeze({ status: 'no-baseline', reachable: baseline.reachable })
  }
  const used = new Set<string>()
  for (let i = 1; i < baseline.path.length; i++) {
    const a = baseline.path[i - 1]!, b = baseline.path[i]!
    used.add(a < b ? a + '/' + b : b + '/' + a)
  }
  const rows = graph.project.passages.map((passage): Row => {
    const { from, to } = passage
    const result = search(graph, [from, to], counters)
    if (result.status === 'unreachable') return Object.freeze({ passage, outcome: 'disconnected' })
    const delta = result.cost - baseline.cost
    const outcome = delta > 0 ? 'longer' : used.has(from + '/' + to) ? 'equal' : 'intact'
    return Object.freeze({ passage, outcome, cost: result.cost, delta })
  })
  // Stable sort keeps the input tuple order for equal effects.
  const order = ['disconnected', 'longer', 'equal', 'intact']
  rows.sort((a, b) => a.outcome === 'longer' && b.outcome === 'longer'
    ? b.delta - a.delta : order.indexOf(a.outcome) - order.indexOf(b.outcome))
  return Object.freeze({ status: 'complete', baseline, rows: Object.freeze(rows) })
}
