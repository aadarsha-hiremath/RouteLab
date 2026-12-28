import { appendRecords, checkByteLength, parseText } from '../src/codec.ts'
import { InputError, isId, limits } from '../src/domain.ts'
import type { Project } from '../src/domain.ts'
import { validateProject } from '../src/validation.ts'
import { keyOf } from './protocol.ts'

export const empty: Project = { rooms: [], passages: [], entry: '', objective: '' }
export const sample = parseText(`RouteLab 1
title Foundry Crossing
room S
room X
room A
room B
room C
room D
room E
room T
passage S A 1
passage S B 1
passage S X 1
passage A C 1
passage B C 1
passage C D 1
passage C E 2
passage E D 2
passage D T 1
entry S
objective T`)

export function snapshot(d: Project): Project | undefined {
  if (d.rooms.length >= 2 && d.entry && d.objective) return validateProject(d)
  return undefined
}

// Supply a temporary pair solely to validate incomplete records through the same codec.
// Neither the pair nor any padding for a zero/one-room draft is committed.
function checked(d: Project) {
  const rooms = d.rooms.slice()
  for (const id of ['0', '1']) if (rooms.length < 2 && !rooms.includes(id)) rooms.push(id)
  const entry = d.entry || rooms.find(x => x !== d.objective)!
  const objective = d.objective || rooms.find(x => x !== entry)!
  const valid = validateProject({ ...d, rooms, entry, objective })
  if (d.rooms.length < 2 && (d.passages.length || (d.entry && !d.rooms.includes(d.entry))
    || (d.objective && !d.rooms.includes(d.objective)))) throw new InputError('reference','room')
  return { ...valid, rooms: d.rooms.length < 2 ? d.rooms : valid.rooms, entry: d.entry, objective: d.objective }
}

export function rename(d: Project, id: string, old?: string): Project {
  if (!isId(id)) throw new InputError('identifier', 'room')
  const change = (name: string) => old && name === old ? id : name
  return checked({ ...d, rooms: old ? d.rooms.map(change) : [...d.rooms, id],
    entry: change(d.entry), objective: change(d.objective),
    passages: d.passages.map(p => ({ ...p, from: change(p.from), to: change(p.to) })) })
}

export function remove(d: Project, value: string) {
  return checked({ ...d, rooms: d.rooms.filter(id => id !== value),
    passages: d.passages.filter(p => p.from !== value && p.to !== value && keyOf(p) !== value),
    entry: d.entry === value ? '' : d.entry, objective: d.objective === value ? '' : d.objective })
}

export function title(d: Project, value: string) {
  const { title: _, ...rest } = d
  return checked(value ? { ...rest, title: value } : rest)
}

export function endpoint(d: Project, field: 'entry'|'objective', id: string) {
  return checked({ ...d, [field]: id })
}

export function passage(d: Project, a: string, b: string, token: string, old?: string) {
  if (!isId(a) || !isId(b)) throw new InputError('identifier','passage')
  if (/\s/.test(token) || token.length > limits.line) throw new InputError('cost','cost')
  const base = old ? remove(d, old) : d
  return paste(base, 'passage ' + a + ' ' + b + ' ' + token)
}

export function paste(d: Project, text: string): Project {
  checkByteLength(text.length)
  if (text.includes('\r') && /\r(?!\n)/.test(text)) throw new InputError('encoding','paste')
  const prefix = ['RouteLab 1', ...d.rooms.map(id => 'room ' + id),
    ...d.passages.map(p => ['passage',p.from,p.to,p.cost].join(' '))]
  if (d.title) prefix.push('title ' + d.title)
  const added = text.matchAll(/^room[ \t]([^\r\n \t]+)\r?$/gm)
  const pair = d.rooms.slice(0, 2)
  for (const hit of added) {
    if (pair.length === 2) break
    if (isId(hit[1]) && !pair.includes(hit[1])) pair.push(hit[1])
  }
  if (pair.length < 2 && !d.rooms.length && /^room[ \t]([^\r\n \t]+)(?:\r?\n)?$/.test(text)) {
    return rename(d, text.slice(5).replace(/\r?\n$/, ''))
  }
  if (pair.length < 2) throw new InputError('missing', 'two distinct rooms')
  prefix.push('entry ' + pair[0], 'objective ' + pair[1])
  const result = appendRecords(prefix.join('\n'), text)
  return { ...result, entry: d.entry, objective: d.objective }
}
