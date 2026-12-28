import { InputError, limits } from './domain.ts'
import type { Project } from './domain.ts'
import { validateProject } from './validation.ts'
import type { Locations } from './validation.ts'

export function checkByteLength(bytes: number): void {
  if (!Number.isSafeInteger(bytes) || bytes < 0 || bytes > limits.bytes) {
    throw new InputError('size', 'bytes')
  }
}

export function decode(bytes: Uint8Array): Project {
  checkByteLength(bytes.byteLength)
  if (bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) {
    throw new InputError('encoding', 'BOM', 1)
  }
  let text: string
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  } catch (error) {
    if (!(error instanceof TypeError)) throw error
    throw new InputError('encoding', 'UTF-8')
  }
  return parseText(text)
}

// Check the raw draft before splitting. Only the final terminator is optional.
function records(text: string): string[] {
  if (typeof text !== 'string') throw new InputError('format', 'text')
  checkByteLength(text.length)
  const rows: string[] = []
  for (let start = 0; start < text.length;) {
    const num = rows.length + 1
    if (num > limits.records) throw new InputError('size', 'records', num)
    const lf = text.indexOf('\n', start)
    const end = lf < 0 ? text.length : text[lf - 1] === '\r' ? lf - 1 : lf
    if (end - start > limits.line) throw new InputError('size', 'line', num)
    const row = text.slice(start, end)
    if (/[^\t -~]/.test(row)) throw new InputError('encoding', 'record', num)
    if (!row) throw new InputError('format', 'blank', num)
    rows.push(row)
    if (lf < 0) break
    start = lf + 1
  }
  return rows
}

export function parseText(text: string): Project {
  const rows = records(text)
  if (rows[0] !== 'RouteLab 1') {
    throw new InputError(rows[0]?.startsWith('RouteLab ') ? 'version' : 'format', 'header', 1)
  }
  const rooms: string[] = []
  const passages = []
  const fields: { title?: string; entry?: string; objective?: string } = {}
  const lines: Locations = { rooms: [], passages: [] }
  for (let i = 1; i < rows.length; i++) {
    const row = rows[i]!
    const line = i + 1
    const parts = row.split(/[ \t]/)
    const kind = parts[0]
    if (kind === 'title' || kind === 'entry' || kind === 'objective') {
      if (lines[kind] !== undefined) throw new InputError('duplicate', kind, line, lines[kind])
      if (parts.length < 2 || (kind !== 'title' && parts.length !== 2)) {
        throw new InputError('format', kind, line)
      }
      fields[kind] = row.slice(kind.length + 1)
      lines[kind] = line
    } else if (kind === 'room' && parts.length === 2) {
      if (rooms.length === limits.rooms) throw new InputError('size', 'rooms', line)
      rooms.push(parts[1]!)
      lines.rooms.push(line)
    } else if (kind === 'passage' && parts.length === 4) {
      if (passages.length === limits.passages) throw new InputError('size', 'passages', line)
      const token = parts[3]!
      if (!/^[1-9][0-9]{0,8}$/.test(token)) throw new InputError('cost', 'cost', line)
      passages.push({ from: parts[1], to: parts[2], cost: Number(token) })
      lines.passages.push(line)
    } else {
      throw new InputError('format', 'record', line)
    }
  }
  return validateProject({ rooms, passages, ...fields }, lines)
}

export function appendRecords(draft: string, paste: string): Project {
  checkByteLength(draft.length + paste.length + Number(!!draft && !draft.endsWith('\n')))
  // A separator must not silently turn an existing lone CR into a valid CRLF.
  if (draft.endsWith('\r')) records(draft)
  const added = records(paste)
  if (!added.length) throw new InputError('format', 'paste')
  for (const [i, row] of added.entries()) {
    if (!/^(room|passage)[ \t]/.test(row)) throw new InputError('format', 'paste', i + 1)
  }
  return parseText(draft + (draft && !draft.endsWith('\n') ? '\n' : '') + paste)
}

export function encode(input: Project): Uint8Array {
  const doc = validateProject(input)
  const rows = ['RouteLab 1']
  if (doc.title !== undefined) rows.push('title ' + doc.title)
  for (const name of doc.rooms) rows.push('room ' + name)
  for (const { from, to, cost } of doc.passages) rows.push(['passage', from, to, cost].join(' '))
  rows.push('entry ' + doc.entry, 'objective ' + doc.objective)
  const bytes = new TextEncoder().encode(rows.join('\n') + '\n')
  checkByteLength(bytes.byteLength)
  return bytes
}
