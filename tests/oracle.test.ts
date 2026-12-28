import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Graph } from '../src/graph.ts'
import type { Passage, Project } from '../src/domain.ts'
import { Counters, search } from '../src/search.ts'
import type { Result } from '../src/search.ts'
import { explain, summarize } from '../src/resilience.ts'
import { reference } from './oracle.ts'

function *corpus() {
  for (let n = 2; n <= 10; n++) {
    const rooms = Array.from({ length: n }, (_, i) => String.fromCharCode(65 + i))
    const count = n <= 4 ? 3 ** (n * (n - 1) / 2) : 10
    for (let trial = 0; trial < count; trial++) {
      const seed = n <= 4 ? trial : trial + 1729
      let state = seed
      const passages: Passage[] = []
      for (let i = 0; i < n; i++) {
        for (let j = i + 1; j < n; j++) {
          let cost: number
          if (n <= 4) {
            cost = state % 3
            state = Math.floor(state / 3)
          } else {
            state = (Math.imul(state, 1664525) + 1013904223) >>> 0
            cost = state % 4 === 0 ? 0 : 1 + state % 9
          }
          if (cost) passages.push({ from: rooms[i]!, to: rooms[j]!, cost })
        }
      }
      yield { rooms, passages, seed }
    }
  }
}

function checkWitness(doc: Project, actual: Result, oracle: ReturnType<typeof reference>) {
  const optimum = oracle.distance(doc.entry, doc.objective)
  if (actual.status === 'unreachable') {
    assert.equal(optimum, null)
    assert.deepEqual(actual.reachable, oracle.reachable(doc.entry))
    assert.equal('cost' in actual, false)
  } else {
    assert.equal(actual.path[0], doc.entry)
    assert.equal(actual.path.at(-1), doc.objective)
    assert.equal(new Set(actual.path).size, actual.path.length)
    assert.equal(oracle.sum(actual.path), optimum)
    assert.equal(BigInt(actual.cost), optimum)
  }
}

test('AC-06–09: all ordered pairs and every raw deletion against exact Floyd–Warshall and DFS', t => {
  let graphs = 0, pairs = 0, trials = 0, details = 0
  for (const { rooms, passages, seed } of corpus()) {
    graphs++
    const context = { n: rooms.length, seed, entry: '', objective: '', deletion: -1 }
    try {
      const queries = rooms.flatMap(entry => rooms.filter(id => id !== entry).map(objective => {
        pairs++
        context.entry = entry
        context.objective = objective
        const doc = { rooms, passages, entry, objective }
        const graph = new Graph(doc)
        const stats = new Counters()
        const summary = summarize(graph, stats)
        const reordered = new Graph({ entry, objective, rooms: [...rooms].reverse(),
          passages: [...passages].reverse().map(({from, to, cost}) => ({from: to, to: from, cost})) })
        assert.deepEqual(summarize(reordered), summary)
        assert.deepEqual(summarize(graph), summary)
        if (summary.status === 'complete') {
          assert.equal(stats.searches, summary.baseline.path.length)
          assert.equal(summary.rows.length, passages.length)
          assert.equal(new Set(summary.rows.map(row => row.passage)).size, passages.length)
        } else {
          assert.equal(stats.searches, 1)
          assert.equal('rows' in summary, false)
        }
        return { doc, graph, summary, reordered }
      }))

      for (let i = -1; i < passages.length; i++) {
        const oracle = reference({ rooms, passages }, i)
        const edge = passages[i]
        for (const { doc, graph, summary, reordered } of queries) {
          Object.assign(context, { entry: doc.entry, objective: doc.objective, deletion: i })
          if (!edge) {
            checkWitness(doc, summary.status === 'complete' ? summary.baseline :
              { status: 'unreachable', reachable: summary.reachable }, oracle)
            continue
          }
          trials++
          const closed = [edge.to, edge.from] as const
          const full = search(graph, closed)
          checkWitness(doc, full, oracle)
          assert.deepEqual(search(reordered, [edge.from, edge.to]), full)
          if (summary.status === 'no-baseline') {
            assert.equal(full.status, 'unreachable')
            continue
          }
          const row = summary.rows.find(r => r.passage === graph.resolve(closed))
          assert.ok(row)
          const { path, cost } = summary.baseline
          const used = path.some((a, j) =>
            (a === edge.from && path[j + 1] === edge.to) || (a === edge.to && path[j + 1] === edge.from))
          const stats = new Counters()
          const witness = explain(graph, summary, closed, stats)
          details++
          assert.equal(stats.searches, used ? 1 : 0)
          checkWitness(doc, witness, oracle)
          assert.deepEqual(witness, full)
          if (full.status === 'unreachable') {
            assert.equal(row.outcome, 'disconnected')
            assert.ok(!('cost' in row) && !('delta' in row))
          } else {
            assert.ok(full.cost >= cost)
            assert.equal(row.outcome, !used ? 'intact' : full.cost > cost ? 'longer' : 'equal')
            assert.equal(row.cost, full.cost)
            assert.equal(row.delta, full.cost - cost)
          }
        }
      }
    } catch (cause) {
      throw new Error(JSON.stringify({ ...context, passages }), { cause })
    }
  }
  assert.equal(graphs, 819)
  t.diagnostic(JSON.stringify({ graphs, pairs, trials, details }))
})

test('increased costs cannot reduce distance, scaling preserves outcomes, adding an edge cannot raise cost', () => {
  for (const { rooms, passages } of corpus()) {
    const doc = { rooms, passages, entry: rooms[0]!, objective: rooms.at(-1)! }
    const base = summarize(new Graph(doc))
    const scaled = summarize(new Graph({ ...doc, passages: passages.map(e => ({ ...e, cost: e.cost * 13 })) }))
    assert.equal(base.status, scaled.status)
    if (base.status === 'complete' && scaled.status === 'complete') {
      assert.equal(scaled.baseline.cost, base.baseline.cost * 13)
      assert.deepEqual(scaled.baseline.path, base.baseline.path)
      base.rows.forEach((r, i) => {
        const other = scaled.rows[i]!
        assert.equal(r.outcome, other.outcome)
        if (r.outcome !== 'disconnected' && other.outcome !== 'disconnected') {
          assert.equal(other.delta, 13 * r.delta)
          assert.equal(other.cost, 13 * r.cost)
        }
      })
    }
    const raised = search(new Graph({ ...doc,
      passages: passages.map((e,i) => i ? e : { ...e, cost: e.cost + 9 }) }))
    if (base.status === 'complete') {
      assert.ok(raised.status === 'found' && raised.cost >= base.baseline.cost)
    } else assert.equal(raised.status, 'unreachable')
    if (!passages.some(e => e.from === doc.entry && e.to === doc.objective)) {
      const added = search(new Graph({ ...doc, passages: [...passages,
        { from: doc.entry, to: doc.objective, cost: 3 }] }))
      assert.ok(added.status === 'found' && added.cost <= 3)
      if (base.status === 'complete') assert.ok(added.cost <= base.baseline.cost)
    }
  }
})
