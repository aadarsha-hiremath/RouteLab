import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Graph } from '../src/graph.ts'
import { InputError, IntegrityError } from '../src/domain.ts'
import type { Pair, Passage } from '../src/domain.ts'
import { MinHeap } from '../src/min-heap.ts'
import { checkedAdd, Counters, search } from '../src/search.ts'
import { explain, summarize } from '../src/resilience.ts'
import { verifyUnreachable } from '../src/reachability.ts'
import { network, sample, workloads } from '../benchmarks/fixtures.ts'
import { exhaustive } from '../benchmarks/exhaustive.ts'

function fixture(edges: [string,string,number][], entry = 'S', objective = 'T', isolates: string[] = []) {
  const passages = edges.map(([from,to,cost]) => ({ from, to, cost }))
  const rooms = [...new Set([entry, objective, ...isolates, ...passages.flatMap(e => [e.from,e.to])])]
  return new Graph({ rooms, passages, entry, objective })
}

test('AC-06: stable heap invariant and ordering after interleaved operations', () => {
  const heap = new MinHeap<number>()
  assert.equal(heap.pop(), undefined)
  for (const priority of [NaN, Infinity, -Infinity]) assert.throws(() => heap.push(1, priority), RangeError)
  const reference: { value: number; priority: number }[] = []
  function pop() {
    reference.sort((a,b) => a.priority - b.priority || a.value - b.value)
    assert.equal(heap.pop(), reference.shift()?.value)
  }
  function invariant() {
    assert.equal(heap.size, reference.length)
    // Inspect the private backing array only in this white-box invariant test.
    const entries = heap['entries']
    for (let i = 1; i < entries.length; i++) {
      const parent = entries[Math.floor((i-1)/2)]!, child = entries[i]!
      assert.ok(parent.priority < child.priority ||
        (parent.priority === child.priority && parent.sequence < child.sequence))
    }
  }
  for (let i = 0; i < 4097; i++) {
    const priority = (i * 17) % 13
    heap.push(i, priority)
    reference.push({ value: i, priority })
    if (i % 3 !== 0) pop()
    invariant()
  }
  while (reference.length) { pop(); invariant() }
  assert.equal(heap.pop(), undefined)
  heap.push(42, 0)
  assert.equal(heap.pop(), 42)
})

test('AC-03: exact sums, maximum chain, disconnected sentinel and one-unit differences', () => {
  const large = new Graph(network(512, 511, 'max'))
  const result = search(large)
  assert.equal(result.status, 'found')
  assert.equal(result.path.length, 512)
  assert.equal(BigInt(result.cost), 511n * 999_999_999n)
  assert.equal(checkedAdd(result.cost, 999_999_999), 511_999_999_488)
  for (const n of [NaN, Infinity, -1, 0.1, 2**53, 511_999_999_488]) {
    assert.throws(() => checkedAdd(n, 1), IntegrityError)
  }
  for (const n of [0, NaN, Infinity, -1, 1e9, 1.5]) assert.throws(() => checkedAdd(1, n), IntegrityError)
  const summary = summarize(large)
  assert.equal(summary.status, 'complete')
  assert.ok(summary.rows.every(r => r.outcome === 'disconnected'))
  assert.deepEqual(explain(large, summary, ['R001','R000']), { status: 'unreachable', reachable: ['R000'] })
  assert.doesNotMatch(JSON.stringify(summary), /Infinity|NaN|null|"delta"/)

  const withBypass = new Graph({ ...large.project, passages: [...large.project.passages,
    { from: 'R000', to: 'R511', cost: 1 }] })
  const bypass = summarize(withBypass)
  assert.equal(bypass.status, 'complete')
  assert.equal(bypass.rows[0]!.outcome, 'longer')
  assert.equal(bypass.rows[0]!.delta, 510_999_999_488)
  const high = 999_999_999
  const close = summarize(fixture([['S','A',high],['A','B',high],['B','C',high],
    ['C','D',high],['C','E',high],['D','T',high],['E','T',high-1]]))
  assert.equal(close.status, 'complete')
  assert.equal(close.baseline.cost, 4_999_999_994)
  assert.ok(close.rows.some(r => r.outcome === 'longer' && r.delta === 1))
})

test('AC-06: FIFO ties and strict improvement, reverse direction, stale goal and pop', () => {
  const g = fixture([['S','A',1],['A','Y',1],['Y','T',1],['S','B',1],['B','X',1],['X','T',1]])
  assert.deepEqual(search(g), { status: 'found', cost: 3, path: ['S','A','Y','T'] })
  assert.deepEqual(search(new Graph({ ...g.project, entry:'T', objective:'S' })),
    { status:'found', cost:3, path:['T','X','B','S'] })
  const improved = fixture([['S','A',7],['S','B',1],['B','A',1],['A','T',8],['S','T',15]])
  const stats = new Counters()
  assert.deepEqual(search(improved, undefined, stats), {status:'found', path:['S','B','A','T'], cost:10})
  assert.equal(stats.stale, 1)
  const late = fixture([['S','T',2],['S','A',1],['A','T',1]])
  assert.deepEqual(search(late), {status:'found', cost:2, path:['S','T']})
  const collision = fixture([['A-B','C',1],['A','B-C',2]], 'A','B-C')
  assert.equal(search(collision, ['C','A-B']).status, 'found')
  assert.equal(search(collision, ['B-C','A']).status, 'unreachable')
  for (const pair of [['A','C'],['X','A'],['A','A']] as const) {
    assert.throws(() => search(collision, pair), InputError)
  }
  assert.throws(() => new Graph({ ...g.project, objective: 'S' }), {category:'endpoints'})
})

test('AC-07, AC-12 core regression: exact set, not merely a cut with no crossing edge', () => {
  const g = fixture([['S','A',1]], 'S', 'T', ['X'])
  assert.deepEqual(summarize(g), { status:'no-baseline', reachable:['A','S'] })
  verifyUnreachable(g.project, ['A','S'])
  for (const bad of [['A','S','X'], ['S'], ['S','A'], ['A','S','T'], ['A','A'], [], null, Array(2)]) {
    assert.throws(() => verifyUnreachable(g.project, bad), IntegrityError)
  }
  verifyUnreachable(g.project, ['S'], ['A','S'])
  assert.throws(() => verifyUnreachable(g.project, ['A','S'], ['S','A']), IntegrityError)
  assert.throws(() => verifyUnreachable(g.project, ['S'], ['S','T']), InputError)
  const joined = fixture([['A','S',1],['T','A',2]], 'S','T',['X'])
  assert.throws(() => verifyUnreachable(joined.project, ['A','S']), IntegrityError)
  verifyUnreachable(joined.project, ['A','S'], ['T','A'])
  assert.throws(() => verifyUnreachable(joined.project, ['A','S','X'], ['A','T']), IntegrityError)
  assert.deepEqual(summarize(fixture([])), {status:'no-baseline', reachable:['S']})
})

test('AC-08, AC-09: the gate, detour, equal alternative, isolated side room and revised layout', () => {
  const g = new Graph(sample('level'))
  const stats = new Counters()
  const s = summarize(g, stats)
  assert.equal(s.status, 'complete')
  assert.deepEqual(s.baseline, {status:'found', path:['S','A','C','D','T'], cost:4})
  assert.equal(stats.searches, 5)
  assert.deepEqual(s.rows.map(r => r.outcome), ['disconnected','longer','equal','equal',
    'intact','intact','intact','intact','intact'])
  assert.deepEqual(explain(g, s, ['D','T']), {status:'unreachable', reachable:['A','B','C','D','E','S','X']})
  assert.deepEqual(explain(g, s, ['D','C']), {status:'found', path:['S','A','C','E','D','T'], cost:7})
  assert.deepEqual(explain(g, s, ['A','S']), {status:'found', path:['S','B','C','D','T'], cost:4})
  assert.equal(explain(g,s,['X','S']), s.baseline)
  const edited = new Graph({ ...g.project, passages: [...g.project.passages, {from:'T',to:'E',cost:2}] })
  const after = summarize(edited)
  assert.equal(after.status, 'complete')
  assert.deepEqual(after.baseline, s.baseline)
  assert.ok(after.rows.every(r => r.outcome !== 'disconnected'))
  for (const pair of [['C','D'],['D','T']] as const) {
    assert.deepEqual(explain(edited, after, pair), {status:'found', path:['S','A','C','E','T'], cost:6})
  }
  assert.throws(() => explain(edited,s,['D','T']), IntegrityError)
  assert.deepEqual(summarize(g), s)
})

test('AC-09, AC-13 core: compare selective with all-edge reruns, bounds and immutability', () => {
  for (const [name, input] of workloads()) {
    const graph = new Graph(input)
    const before = JSON.stringify(graph)
    const stats = new Counters()
    const s = summarize(graph, stats)
    assert.deepEqual(s, exhaustive(graph), name)
    const n = input.rooms.length, m = input.passages.length
    assert.ok(stats.searches <= n && stats.pushes <= (2*m+1) * stats.searches)
    assert.ok(stats.peak <= 2*m+1 && stats.arcs <= 2*m*stats.searches)
    if (s.status === 'complete') {
      assert.equal(stats.searches, s.baseline.path.length)
      if (name.startsWith('full')) {
        assert.equal(s.baseline.cost, n-1)
        assert.equal(stats.searches,n)
      }
      if (name.startsWith('star')) assert.equal(s.baseline.cost,2)
      if (name.startsWith('short')) assert.equal(s.baseline.cost,1)
      const closed = (p: Passage): Pair => [p.to,p.from]
      const row = s.rows[0]!
      assert.deepEqual(explain(graph,s,closed(row.passage)), search(graph,closed(row.passage)))
    }
    assert.equal(JSON.stringify(graph), before)
  }
})
