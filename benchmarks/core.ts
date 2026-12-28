import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync, readdirSync } from 'node:fs'
import { arch, cpus, platform, release, totalmem } from 'node:os'
import { performance } from 'node:perf_hooks'
import { decode, encode } from '../src/codec.ts'
import { InputError } from '../src/domain.ts'
import { Graph } from '../src/graph.ts'
import { Counters, search } from '../src/search.ts'
import { summarize } from '../src/resilience.ts'
import { exhaustive } from './exhaustive.ts'
import { tiers, workloads } from './fixtures.ts'

const hash = (data: string | Uint8Array) => createHash('sha256').update(data).digest('hex')
const sources: Record<string, string> = {}
for (const dir of ['src', 'benchmarks', 'fixtures']) {
  for (const name of readdirSync(dir).sort()) {
    const path = dir + '/' + name
    sources[path] = hash(Uint8Array.from(readFileSync(path)))
  }
}
const print = (item: unknown) => console.log(JSON.stringify(item))
print({ started: new Date(), node: process.version, platform: platform(), release: release(),
  arch: arch(), cpu: cpus()[0]?.model, ramBytes: totalmem(), flags: process.execArgv,
  sources, warmups: 3, minimumBatchMs: 100, initialSamples: 11 })

type Task = () => unknown
type Sample = { count: number; elapsedMs: number; ms: number }

function batch(task: Task): Sample {
  let count = 0, elapsedMs: number
  const start = performance.now()
  do {
    task()
    count++
    elapsedMs = performance.now() - start
  } while (elapsedMs < 100)
  return { count, elapsedMs, ms: elapsedMs / count }
}

function distribution(samples: Sample[]) {
  const sorted = samples.map(s => s.ms).sort((a, b) => a - b)
  const rank = (p: number) => sorted[Math.ceil(p * sorted.length) - 1]!
  return { min: sorted[0], q1: rank(0.25), median: rank(0.5), q3: rank(0.75),
    p95: rank(0.95), max: sorted.at(-1) }
}

function measure(tasks: Record<string, Task>) {
  const cases = Object.entries(tasks).map(([name, task]) => ({ name, task, samples: new Array<Sample>() }))
  for (let i = 0; i < 3; i++) for (const c of cases) c.task()
  function rounds(active: typeof cases, start: number) {
    for (let i = start; i < start + 11; i++) {
      for (const c of i % 2 ? [...active].reverse() : active) c.samples.push(batch(c.task))
    }
  }
  rounds(cases, 0)
  const noisy = cases.filter(c => {
    const { q1, median, q3 } = distribution(c.samples)
    return q3 - q1 > 0.25 * median
  })
  rounds(noisy, 11)
  return Object.fromEntries(cases.map(({ name, samples }) => [name, {
    initial: distribution(samples.slice(0, 11)), final: distribution(samples), samples,
  }]))
}

let failures = 0
for (const [name, input] of workloads()) {
  try {
    const bytes = encode(input)
    const canonical = new TextDecoder().decode(bytes)
    const doc = decode(bytes)
    const graph = new Graph(doc)
    const n = doc.rooms.length, m = doc.passages.length
    const tier = tiers.find(t => n <= t.n && m <= t.m)!
    const selective = new Counters(), control = new Counters()
    const before = process.memoryUsage()
    const result = summarize(graph, selective)
    const after = process.memoryUsage()
    assert.deepEqual(result, exhaustive(graph, control))
    const k = result.status === 'complete' ? result.baseline.path.length - 1 : null
    assert.equal(selective.searches, (k ?? 0) + 1)
    assert.equal(control.searches, k === null ? 1 : m + 1)
    const metrics = measure({
      build: () => new Graph(doc),
      search: () => search(graph),
      summary: () => summarize(graph),
      exhaustive: () => exhaustive(graph),
    })
    const pass = metrics.search!.final.median <= tier.search && metrics.summary!.final.median <= tier.summary
    if (!pass) failures++
    print({ name, tier: tier.name, n, m, k, cost: result.status === 'complete' ? result.baseline.cost : null,
      digest: hash(bytes), canonical, selective, control, before, after, metrics, pass })
    console.error(name, 'search / summary / control ms',
      ...['search', 'summary', 'exhaustive'].map(key => metrics[key]!.final.median.toFixed(4)), pass)
  } catch (error) {
    print({ name, failure: String(error) })
    throw error
  }
}

const oversized = new Uint8Array(262145)
const badCost = new TextEncoder().encode('RouteLab 1\nroom A\nroom B\npassage A B 1e400\nentry A\nobjective B\n')
function reject(bytes: Uint8Array, category: string) {
  try {
    decode(bytes)
  } catch (error) {
    if (error instanceof InputError && error.category === category) return
    throw error
  }
  throw Error('Invalid fixture accepted')
}
print({ rejection: measure({ oversized: () => reject(oversized, 'size'), badCost: () => reject(badCost, 'cost') }),
  finished: new Date(), failures, maxRssKiB: process.resourceUsage().maxRSS })
if (failures) process.exitCode = 1
