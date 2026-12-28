import { decode, encode, parseText } from '../src/codec.ts'
import { InputError, limits } from '../src/domain.ts'
import type { Project } from '../src/domain.ts'
export type Point = [number,number]

export type Layout = { w:number; h:number; points:Map<string,Point> }
export type Opened = { doc:Project; layout?:Layout; fallback?:boolean }
const format = 'RouteLab workspace'
// The graph still goes through the unchanged RouteLab 1 codec and its own limits.
const maxBytes = limits.bytes + 65536

export function checkSize(length:number) {
  if (!Number.isSafeInteger(length) || length<0 || length>maxBytes) throw new InputError('size','file')
}

function positions(value:unknown,doc:Project):Layout|undefined {
  if (!value || typeof value!=='object') return
  const {width:w,height:h,rooms} = value as Record<string,unknown>
  if (typeof w!=='number' || !Number.isFinite(w) || w<160 || w>8192 ||
      typeof h!=='number' || !Number.isFinite(h) || h<160 || h>65536 ||
      !Array.isArray(rooms) || rooms.length!==doc.rooms.length) return
  const expected = new Set(doc.rooms)
  const points = new Map<string,Point>()
  for (const item of rooms) {
    if (!Array.isArray(item) || item.length!==3) return
    const [id,x,y] = item
    if (typeof id!=='string' || !expected.delete(id) || !Number.isFinite(x) || !Number.isFinite(y) ||
        x<32 || x>w-32 || y<32 || y>h-32) return
    for (const [a,b] of points.values()) if ((x-a)**2+(y-b)**2<60**2) return
    points.set(id,[x,y])
  }
  return {w,h,points}
}

export function openDocument(bytes:Uint8Array):Opened {
  checkSize(bytes.byteLength)
  if (bytes[0]!==123) return {doc:decode(bytes)}
  let data
  try {
    data = JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes))
  } catch { throw new InputError('format','workspace') }
  if (data?.format!==format || typeof data.graph!=='string') throw new InputError('format','workspace')
  if (data.version!==1) throw new InputError('version','workspace')
  // RouteLab 1 records are ASCII. Enforce the embedded cap independently.
  const doc = parseText(data.graph)
  const layout = positions(data.layout,doc)
  return layout ? {doc,layout} : {doc,fallback:true}
}

export function saveDocument(doc:Project, geometry?:Layout) {
  const bytes = encode(doc)
  if (!geometry) return bytes
  const {w,h,points} = geometry
  const layout = {width:w,height:h,rooms:Array.from(points,([id,[x,y]])=>[id,x,y])}
  if (!positions(layout,doc)) throw new InputError('format','layout')
  const packed = new TextEncoder().encode(JSON.stringify({
    format,version:1,graph:new TextDecoder().decode(bytes),layout
  }))
  checkSize(packed.length)
  return packed
}
