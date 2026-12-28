// No production imports. The input edge is removed by its original row number.
interface Fixture {
  readonly rooms: readonly string[]
  readonly passages: readonly { from: string; to: string; cost: number }[]
}

export function reference(input: Fixture, deleted: number) {
  const { rooms } = input
  const edges = input.passages.filter((_, i) => i !== deleted)
  const matrix = rooms.map((_, i) => rooms.map((_, j): bigint | null => i === j ? 0n : null))
  for (const e of edges) {
    const i = rooms.indexOf(e.from), j = rooms.indexOf(e.to)
    matrix[i]![j] = matrix[j]![i] = BigInt(e.cost)
  }
  for (let k = 0; k < rooms.length; k++) {
    for (let i = 0; i < rooms.length; i++) {
      for (let j = 0; j < rooms.length; j++) {
        const a = matrix[i]![k], b = matrix[k]![j], old = matrix[i]![j]
        if (a != null && b != null && (old == null || a + b < old)) matrix[i]![j] = a + b
      }
    }
  }
  return {
    distance(a: string, b: string) {
      return matrix[rooms.indexOf(a)]![rooms.indexOf(b)]
    },
    reachable(start: string) {
      const stack = [start]
      const seen = new Set<string>()
      while (stack.length) {
        const room = stack.pop()!
        if (seen.has(room)) continue
        seen.add(room)
        for (const edge of edges) {
          if (edge.from === room) stack.push(edge.to)
          if (edge.to === room) stack.push(edge.from)
        }
      }
      return [...seen].sort()
    },
    sum(path: readonly string[]) {
      let sum = 0n
      for (let i = 1; i < path.length; i++) {
        const a = path[i - 1], b = path[i]
        const e = edges.find(edge => (edge.from === a && edge.to === b) || (edge.from === b && edge.to === a))
        if (!e) throw Error('Nonexistent or excluded edge in witness')
        sum += BigInt(e.cost)
      }
      return sum
    },
  }
}
