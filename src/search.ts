import { IntegrityError, limits } from './domain.ts'
import type { Pair, Passage } from './domain.ts'
import type { Graph } from './graph.ts'
import { MinHeap } from './min-heap.ts'

export type Found = Readonly<{ status: 'found'; cost: number; path: readonly string[] }>
export type Unreachable = Readonly<{ status: 'unreachable'; reachable: readonly string[] }>
export type Result = Found | Unreachable

/** Optional counters for separate, untimed measurements. */
export class Counters {
  searches = 0
  arcs = 0
  pushes = 0
  stale = 0
  peak = 0
}

export function checkedAdd(cost: number, weight: number): number {
  const sum = cost + weight
  if (!Number.isSafeInteger(cost) || cost < 0 || !Number.isSafeInteger(weight)
    || weight < 1 || weight > limits.cost || !Number.isSafeInteger(sum)
    || sum > limits.rooms * limits.cost) {
    throw new IntegrityError('Cost outside the exact accumulation bound')
  }
  return sum
}

function reconstruct(graph: Graph, parents: readonly (number | undefined)[], cost: number,
  excluded: Passage | undefined): Found {
  const { rooms } = graph.project
  const reversed = [rooms[graph.objective]!]
  let index = graph.objective
  let total = 0
  while (index !== graph.entry) {
    const previous = parents[index]
    if (previous === undefined || reversed.length >= rooms.length) {
      throw new IntegrityError('Invalid predecessor chain')
    }
    const edge = graph.edgeBetween(rooms[previous]!, rooms[index]!)
    if (edge === excluded) throw new IntegrityError('Closed passage in path')
    total = checkedAdd(total, edge.cost)
    reversed.push(rooms[previous]!)
    index = previous
  }
  if (total !== cost) throw new IntegrityError('Path cost mismatch')
  return Object.freeze({ status: 'found', cost, path: Object.freeze(reversed.reverse()) })
}

export function search(graph: Graph, closed?: Pair, counters?: Counters): Result {
  const excluded = closed === undefined ? undefined : graph.resolve(closed)
  const { entry, objective, adjacency, project } = graph
  const n = project.rooms.length
  const scores = new Array<number | undefined>(n)
  const parents = new Array<number | undefined>(n)
  const settled = new Uint8Array(n)
  const heap = new MinHeap<{ room: number; cost: number }>()
  const bound = 2 * project.passages.length + 1
  let pushes = 0
  function enqueue(room: number, cost: number) {
    if (++pushes > bound) throw new IntegrityError('Too many relaxations')
    scores[room] = cost
    heap.push({ room, cost }, cost)
    if (counters) {
      counters.pushes++
      counters.peak = Math.max(counters.peak, heap.size)
    }
  }

  if (counters) counters.searches++
  enqueue(entry, 0)
  while (heap.size) {
    const { room, cost } = heap.pop()!
    if (settled[room] || scores[room] !== cost) {
      if (counters) counters.stale++
      continue
    }
    settled[room] = 1
    if (room === objective) return reconstruct(graph, parents, cost, excluded)
    for (const { to, passage } of adjacency[room]!) {
      if (counters) counters.arcs++
      if (passage === excluded || settled[to]) continue
      const next = checkedAdd(cost, passage.cost)
      const best = scores[to]
      // First predecessor wins equal costs in canonical neighbor / FIFO heap order.
      if (best !== undefined && next >= best) continue
      parents[to] = room
      enqueue(to, next)
    }
  }
  const reachable = Object.freeze(project.rooms.filter((_, i) => settled[i]))
  return Object.freeze({ status: 'unreachable', reachable })
}
