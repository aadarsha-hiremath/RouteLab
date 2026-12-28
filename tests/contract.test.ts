import assert from 'node:assert/strict'
import { test } from 'node:test'
import { appendRecords, checkByteLength, decode, encode, parseText } from '../src/codec.ts'
import { checkWork, InputError } from '../src/domain.ts'
import { Graph } from '../src/graph.ts'
import { validateProject } from '../src/validation.ts'
import { summarize } from '../src/resilience.ts'
import { network, sample, workloads } from '../benchmarks/fixtures.ts'

const text = 'RouteLab 1\nroom A\nroom B\npassage A B 7\nentry A\nobjective B\n'
const base = parseText(text)
const bytes = (s: string) => new TextEncoder().encode(s)

test('AC-01: blank, editable rows, paste, remove, repair, and change endpoints', () => {
  assert.throws(() => parseText(''), InputError)
  const draft = 'RouteLab 1\nroom A\nentry A\nobjective B'
  assert.throws(() => parseText(draft), InputError)
  const doc = appendRecords(draft, 'passage B A 7\nroom B')
  assert.deepEqual(doc, base)
  assert.throws(() => appendRecords(draft + '\r', 'room B'), { category: 'encoding', line: 4 })
  assert.deepEqual(appendRecords(draft + '\r\n', 'passage A B 7\nroom B'), base)
  const invalid = text.replace('room B\n', '')
  assert.throws(() => parseText(invalid), InputError)
  assert.deepEqual(appendRecords(invalid, 'room B'), base)
  assert.equal(parseText(text.replace('passage A B 7\n', '')).passages.length, 0)
  assert.equal(parseText(text.replace('A B 7', 'A B 9')).passages[0]!.cost, 9)
  assert.equal(parseText(text.replace('entry A', 'entry B').replace('objective B', 'objective A')).entry, 'B')
  for (const paste of ['', 'title hi', 'room Z\nobjective Z', 'room A', 'room Z\n\n']) {
    assert.throws(() => appendRecords(text, paste), InputError)
  }
})

test('AC-02: malformed and unrecognized data never silently round-trip', () => {
  for (const raw of [
    text.replace('RouteLab 1', 'RouteLab 2'), text.replace('RouteLab 1', 'RouteLab\t1'),
    '  ' + text, text + '\n', text + '# comment', text + 'room ', text + 'room B',
    text + 'entry A', text + 'objective A', text + 'title a\ntitle a',
    text + 'room A 1', text + 'passage A C', text + 'room \u0000', text + 'room _A',
    text + 'room a:b', text + 'room -', text + 'room å', text + 'room \ud800',
    text + 'room <script>', text + 'unknown 42', text + 'title a\tb',
    text + 'title  a', text + 'title a ', text + 'title ', text + 'room ' + 'Z'.repeat(33),
    text + 'title ' + 'a'.repeat(81), text.replace('room A', 'room\rA'), text + '\r',
    text.replace('entry A\n', ''), text.replace('objective B\n', ''), text.replace('entry A', 'entry C'),
    text.replace('A B 7', 'A C 7'), text.replace('A B 7', 'B B 7'), text.replace('objective B', 'objective A'),
    text + 'passage A B 8', text + 'passage B A 7', text.replace('room A', 'room  A'),
    text.replace('A B 7', 'A B 7 other'), '{"extra":1e400}', text + 'extra 1e400',
  ]) assert.throws(() => parseText(raw), InputError, JSON.stringify(raw))
  assert.throws(() => decode(Uint8Array.of(0xef, 0xbb, 0xbf, ...bytes(text))), { category: 'encoding' })
  assert.throws(() => decode(Uint8Array.of(...bytes(text + 'title a'), 255)), { category: 'encoding' })
  assert.throws(() => parseText(text + 'passage B A 8'), { category: 'duplicate', line: 7, previousLine: 4 })
  assert.throws(() => parseText(text + 'room A'), { category: 'duplicate', line: 7, previousLine: 2 })
  assert.throws(() => parseText(text + 'title a\ntitle b'), { category: 'duplicate', line: 8, previousLine: 7 })
  assert.throws(() => parseText(text.replace('room B', 'room C')), { field: 'to', line: 4 })
})

test('AC-02, AC-03: raw numeric syntax and runtime objects must both validate', () => {
  for (const token of ['0','-1','+1','01','1.0',' 2','2 ','1e2','1e400','Infinity','NaN',
    '1_000','1.00000000000000001','1000000000','9007199254740992','-0','0x10','1z','']) {
    assert.throws(() => parseText(text.replace('B 7', 'B ' + token)), InputError, token)
  }
  for (const cost of [0, -1, NaN, Infinity, -Infinity, 1.5, 1e9, 2 ** 53, '7', null, undefined]) {
    assert.throws(() => validateProject({ ...base, passages: [{ from: 'A', to: 'B', cost }] }), { category: 'cost' })
  }
  for (const raw of [null, [], {}, { ...base, extra: Infinity }, { ...base, title: undefined },
    { ...base, rooms: Array(2) }, { ...base, rooms: ['A', 'A'] }, { ...base, title: 'X\n' },
    { ...base, entry: 'B' }, { ...base, directed: false }, { ...base, passages: [{ ...base.passages[0], id: 1 }] },
    { ...base, rooms: Object.assign(['A','B'], { extra: 'bad' }) }, { ...base, [Symbol('hidden')]: 1 },
    Object.create(base), Object.defineProperty({...base}, 'title', { get() { return 'x' } })]) {
    assert.throws(() => validateProject(raw), InputError)
  }
  const extra = { ...base, extra: 1e400 }
  assert.throws(() => new Graph(extra), InputError)
  assert.throws(() => encode(extra), InputError)
})

test('AC-04: canonical bytes preserve semantic fields, isolates and exact title', () => {
  const raw = 'RouteLab 1\r\nobjective\tC\npassage C\tA 5\r\nroom X\nroom C\nroom A\nroom B\n' +
    'entry A\npassage A B 2\npassage B C 1\ntitle East  wing'
  const east = decode(bytes(raw))
  assert.deepEqual(east, sample('east'))
  assert.equal(east.title, 'East  wing')
  assert.equal('title' in base, false)
  assert.deepEqual(encode(base), bytes(text))
  const doc = parseText(text + 'room 01\nroom 1\nroom a\nroom A-0_\ntitle <img> "x"  !')
  assert.deepEqual(doc.rooms, ['01','1','A','A-0_','B','a'])
  for (const project of [east, doc, base, sample('level'), parseText(text + 'title x')]) {
    const raw = encode(project)
    assert.deepEqual(decode(raw), project)
    assert.deepEqual(encode(decode(raw)), raw)
    assert.deepEqual(summarize(new Graph(decode(raw))), summarize(new Graph(project)))
  }
})

test('AC-05: maximum canonical file fits, CRLF and independent size guards', () => {
  const doc = network(512, 2048, 'file')
  const raw = encode(doc)
  assert.equal(raw.byteLength, 191668)
  const lines = new TextDecoder().decode(raw).trimEnd().split('\n')
  assert.equal(lines.length, 2564)
  assert.deepEqual(encode(decode(bytes(lines.join('\r\n') + '\r\n'))), raw)
  assert.throws(() => parseText(lines.join('\n') + '\nroom Z'), { category: 'size', field: 'records' })
  checkByteLength(262144)
  for (const n of [-1, 0.1, NaN, Infinity, 262145]) assert.throws(() => checkByteLength(n), InputError)
  assert.throws(() => decode(new Uint8Array(262145)), { field: 'bytes' })
  assert.throws(() => appendRecords(text, 'a'.repeat(262144)), { field: 'bytes' })
  assert.throws(() => parseText(text + 'a'.repeat(128)), { category: 'format' })
  assert.throws(() => parseText(text + 'a'.repeat(129)), { category: 'size', field: 'line' })
  assert.throws(() => validateProject({ ...doc, rooms: [...doc.rooms, 'Z'] }), { field: 'rooms' })
  assert.throws(() => validateProject({ ...doc, passages: [...doc.passages, doc.passages[0]] }), { field: 'passages' })
  assert.throws(() => checkWork(1, 0), InputError)
  assert.throws(() => checkWork(512, 2049), InputError)
  checkWork(512, 2048)
})

test('AC-06: isolated, symmetric, sorted and immutable snapshot', () => {
  const mutable = { ...base, rooms: ['B', 'A', 'X'], passages: [{ from: 'B', to: 'A', cost: 7 }] }
  const g = new Graph(mutable)
  mutable.rooms[0] = 'changed'
  mutable.passages[0]!.cost = 20
  assert.deepEqual(g.project.rooms, ['A','B','X'])
  assert.equal(g.project.passages[0]!.cost, 7)
  assert.equal(g.adjacency[0]![0]!.passage, g.adjacency[1]![0]!.passage)
  assert.deepEqual(g.adjacency[2], [])
  for (const obj of [g, g.project, g.project.rooms, g.project.passages, g.project.passages[0],
    g.adjacency, g.adjacency[0], g.adjacency[0]![0]]) assert.ok(Object.isFrozen(obj))
  const full = new Graph(network(512, 2048, 'full'))
  assert.equal(full.adjacency.flat().length, 4096)
  for (const [i, list] of full.adjacency.entries()) {
    assert.deepEqual(list.map(a => a.to), list.map(a => a.to).sort((a,b) => a-b))
    for (const arc of list) {
      assert.ok(full.adjacency[arc.to]!.some(back => back.to === i && back.passage === arc.passage))
    }
  }
})

test('AC-04, AC-06: canonical replay and restoration of edits for every workload', () => {
  for (const [name, input] of workloads()) {
    const original = validateProject(input)
    const saved = encode(original)
    const restored = decode(saved)
    assert.deepEqual(restored, original, name)
    assert.deepEqual(encode(restored), saved, name)
    const [first, ...rest] = original.passages
    assert.ok(first)
    const changed = validateProject({ ...original, passages: [
      ...rest, { ...first, cost: first.cost === 1 ? 2 : 1 },
    ] })
    const undo = new Graph({ ...changed, passages: [
      ...changed.passages.slice(1), { from: first.to, to: first.from, cost: first.cost },
    ] })
    assert.deepEqual(summarize(undo), summarize(new Graph(original)), name)
  }
})
