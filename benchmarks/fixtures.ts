import { readFileSync } from 'node:fs'
import { decode } from '../src/codec.ts'
import type { Passage, Project } from '../src/domain.ts'

export const tiers = [
  { name: 'small', n: 32, m: 64, side: 5, search: 1, summary: 20 },
  { name: 'medium', n: 128, m: 384, side: 11, search: 3, summary: 150 },
  { name: 'large', n: 512, m: 2048, side: 22, search: 10, summary: 1500 },
]

export function sample(name: 'level' | 'east'): Project {
  return decode(Uint8Array.from(readFileSync(new URL('../fixtures/' + name + '.routelab', import.meta.url))))
}

export function network(n: number, m: number, shape: 'chain' | 'full' | 'short' | 'max' | 'star' | 'file'): Project {
  const rooms = Array.from({ length: n }, (_, i) =>
    ('R' + String(i).padStart(3, '0')).padEnd(shape === 'file' ? 32 : 4, 'Z'))
  const passages: Passage[] = []
  for (let i = 1; i < n; i++) {
    passages.push({ from: rooms[shape === 'star' ? 0 : i - 1]!, to: rooms[i]!,
      cost: shape === 'max' || shape === 'file' ? 999_999_999 : 1 })
  }
  if (shape === 'full' || shape === 'short' || shape === 'file') {
    for (let i = 0; i < n && passages.length < m; i++) {
      for (let j = i + 2; j < n && passages.length < m; j++) {
        const shortcut = shape === 'short' && i === 0 && j === n - 1
        passages.push({ from: rooms[i]!, to: rooms[j]!,
          cost: shape === 'file' ? 999_999_999 : shortcut ? 1 : n + 1 })
      }
    }
  }
  return { rooms, passages, entry: rooms[shape === 'star' ? 1 : 0]!, objective: rooms[n - 1]!,
    ...(shape === 'file' ? { title: 'W'.repeat(80) } : {}) }
}

function grid(side: number, shape: 'ties' | 'weighted' | 'isolated'): Project {
  const n = side * side
  const rooms = Array.from({ length: n }, (_, i) => 'R' + String(i).padStart(3, '0'))
  const passages: Passage[] = []
  let state = 1729
  for (let i = 0; i < n; i++) {
    for (const j of [i + 1, i + side]) {
      if (j >= n || (j === i + 1 && j % side === 0)) continue
      state = (Math.imul(1664525, state) + 1013904223) >>> 0
      if (shape === 'isolated' && j === n - 1) continue
      passages.push({ from: rooms[i]!, to: rooms[j]!, cost: shape === 'ties' ? 1 : 1 + state % 9 })
    }
  }
  return { rooms, passages, entry: rooms[0]!, objective: rooms[n - 1]! }
}

export function* workloads(): Generator<[string, Project]> {
  const original = sample('level')
  yield ['level', original]
  yield ['edited', { ...original, passages: [...original.passages, { from: 'E', to: 'T', cost: 2 }] }]
  yield ['east', sample('east')]
  for (const { n, m, side } of tiers) {
    for (const shape of ['chain', 'full', 'short', 'star', 'max'] as const) {
      yield [shape + n, network(n, m, shape)]
    }
    for (const shape of ['ties', 'weighted', 'isolated'] as const) {
      yield [shape + side, grid(side, shape)]
    }
  }
  yield ['file512', network(512, 2048, 'file')]
}
