import { decode, encode } from '../src/codec.ts'
import { Graph } from '../src/graph.ts'
import { summarize } from '../src/resilience.ts'
import { search } from '../src/search.ts'
import { checkEnvelope, keyOf, requireValid } from './protocol.ts'
import type { Request, Reply } from './protocol.ts'

export function compute(request: Request): Reply {
  checkEnvelope(request, 'bytes')
  const { bytes, ...job } = request
  requireValid(bytes instanceof Uint8Array)
  const doc = decode(bytes)
  const canonical = encode(doc)
  requireValid(bytes.length === canonical.length && bytes.every((n, i) => n === canonical[i]))
  requireValid(doc.entry === job.entry && doc.objective === job.objective)
  const graph = new Graph(doc)
  if (job.op === 'summary') return { ...job, result: summarize(graph) }
  const edge = doc.passages.find(p => keyOf(p) === job.key)
  requireValid(edge)
  return { ...job, result: search(graph, [edge.from, edge.to]) }
}
