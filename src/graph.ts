import { InputError, IntegrityError, isId, pairKey } from './domain.ts'
import type { Pair, Passage, Project } from './domain.ts'
import { validateProject } from './validation.ts'

interface Neighbor {
  readonly to: number
  readonly passage: Passage
}

/** All queries use this immutable document's pair. Both arcs share one passage. */
export class Graph {
  readonly project: Project
  readonly entry: number
  readonly objective: number
  readonly adjacency: readonly (readonly Neighbor[])[]
  readonly #edges = new Map<string, Passage>()

  constructor(input: Project) {
    const doc = validateProject(input)
    this.project = doc
    const index = new Map(doc.rooms.map((room, i) => [room, i]))
    this.entry = index.get(doc.entry)!
    this.objective = index.get(doc.objective)!
    const lists = doc.rooms.map((): Neighbor[] => [])
    for (const passage of doc.passages) {
      const from = index.get(passage.from)!
      const to = index.get(passage.to)!
      this.#edges.set(pairKey(passage.from, passage.to), passage)
      lists[from]!.push(Object.freeze({ to, passage }))
      lists[to]!.push(Object.freeze({ to: from, passage }))
    }
    this.adjacency = Object.freeze(lists.map(list => Object.freeze(list.sort((a, b) => a.to - b.to))))
    Object.freeze(this)
  }

  resolve(pair: Pair): Passage {
    if (Array.isArray(pair) && pair.length === 2 && isId(pair[0]) && isId(pair[1])) {
      const passage = this.#edges.get(pairKey(pair[0], pair[1]))
      if (passage) return passage
    }
    throw new InputError('exclusion', 'passage')
  }

  edgeBetween(a: string, b: string): Passage {
    const edge = this.#edges.get(pairKey(a, b))
    if (!edge) throw new IntegrityError('Broken route')
    return edge
  }
}
