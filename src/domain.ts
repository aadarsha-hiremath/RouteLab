export const limits = Object.freeze({
  rooms: 512, passages: 2048, cost: 999_999_999, work: 2_359_296,
  bytes: 262_144, records: 2564, line: 128,
})

export type Pair = readonly [string, string]
export type Passage = Readonly<{ from: string; to: string; cost: number }>
export interface Project {
  readonly title?: string
  readonly rooms: readonly string[]
  readonly passages: readonly Passage[]
  readonly entry: string
  readonly objective: string
}

type Category = 'size' | 'encoding' | 'version' | 'format' | 'missing' | 'duplicate'
  | 'identifier' | 'cost' | 'reference' | 'endpoints' | 'loop' | 'exclusion'

export class InputError extends Error {
  readonly category: Category
  readonly field: string
  readonly line: number | undefined
  readonly previousLine: number | undefined

  constructor(category: Category, field: string, line?: number, previousLine?: number) {
    super([category, field, line && 'line ' + line, previousLine && 'first at line ' + previousLine]
      .filter(Boolean).join(' · '))
    this.name = 'InputError'
    this.category = category
    this.field = field
    this.line = line
    this.previousLine = previousLine
  }
}

export class IntegrityError extends Error {}

export function compare(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0
}

export function comparePassages(a: Passage, b: Passage): number {
  return compare(a.from, b.from) || compare(a.to, b.to)
}

// A colon cannot occur inside a validated ID. Never sort using the joined key.
export function pairKey(a: string, b: string): string {
  return a < b ? a + ':' + b : b + ':' + a
}

export function isId(value: unknown): value is string {
  return typeof value === 'string' && /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,31}$/.test(value)
}

export function checkWork(n: number, m: number): void {
  if (n < 2 || n > limits.rooms || !Number.isInteger(n)) throw new InputError('size', 'rooms')
  if (m < 0 || m > limits.passages || !Number.isInteger(m)) throw new InputError('size', 'passages')
  if (n * (n + 2 * m) > limits.work) throw new InputError('size', 'work')
}
