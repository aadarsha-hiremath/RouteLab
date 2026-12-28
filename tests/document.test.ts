import { test } from 'node:test'
import assert from 'node:assert/strict'
import { encode } from '../src/codec.ts'
import { limits } from '../src/domain.ts'
import { checkSize, openDocument, saveDocument } from '../app/document.ts'
import type { Layout, Point } from '../app/document.ts'

const doc = { title:'Two "rooms"', rooms:['A','B'], entry:'A', objective:'B', passages:[{from:'A',to:'B',cost:7}] }
const graph = new TextDecoder().decode(encode(doc))
const layout = {width:160,height:160,rooms:[['B',92,32],['A',32,32]]}
const envelope = {format:'RouteLab workspace',version:1,graph,layout}
const pack = (data:unknown) => new TextEncoder().encode(JSON.stringify(data))
const geometry:Layout = {w:160,h:160,points:new Map<string,Point>([['B',[92,32]],['A',[32,32]]])}
test('CB-06 canonical graph, workspace v1 and exact restored order by ID',()=>{
  assert.deepEqual(saveDocument(doc),encode(doc))
  assert.deepEqual(openDocument(encode(doc)),{doc})
  assert.deepEqual(saveDocument(doc,geometry),pack(envelope))
  assert.deepEqual(openDocument(pack(envelope)),{doc,layout:geometry})
  const reordered={layout,graph:graph.replaceAll('\n','\r\n'),version:1,format:envelope.format}
  assert.deepEqual(openDocument(pack(reordered)),{doc,layout:geometry})
  const max={w:8192,h:65536,points:new Map<string,Point>([['A',[8160,65504]],['B',[99.25,100.75]]])}
  assert.deepEqual(openDocument(saveDocument(doc,max)),{doc,layout:max})
})

test('CB-07 invalid or absent layout discards all points, never the valid graph',()=>{
  const recover=(bytes:Uint8Array)=>assert.deepEqual(openDocument(bytes),{doc,fallback:true})
  for (const value of [null,undefined,[],{},false,'invalid',...[
    {width:159},{width:8193},{height:159},{height:65537},{height:'160'},{width:null},
    {rooms:[]},{rooms:[['A',32,32]]},{rooms:[...layout.rooms,['C',128,128]]},
    ...[['B',92,128],['C',32,32],[null,32,32],['A',32],['A',32,32,32],['A',32,'32'],
      ['A',null,32],['A',31.99,32],['A',128.01,120],['A',32,129],['A',32.01,32],
      ['A',92,32],['A',50,74],{}].map(row=>({rooms:[layout.rooms[0],row]}))
  ].map(change=>({...layout,...change}))]) recover(pack({...envelope,layout:value}))
  for (const raw of ['1e999','-1e999']) recover(new TextEncoder().encode(JSON.stringify(envelope).replace('92',raw)))
})

test('CB-07 invalid workspace exports fail instead of writing a graph-only copy',()=>{
  for (const point of [[NaN,50],[32,Infinity],[129,120],[90,33]] as Point[]) {
    const points=new Map(geometry.points)
    points.set('A',point)
    assert.throws(()=>saveDocument(doc,{...geometry,points}),/layout/)
  }
  assert.throws(()=>saveDocument(doc,{...geometry,h:Infinity}),/layout/)
  assert.throws(()=>saveDocument(doc,{...geometry,points:new Map()}),/layout/)
  assert.throws(()=>saveDocument({...doc,entry:'X'},geometry))
})

test('CB-06 reject malformed headers, encoding, versions and invalid embedded graphs',()=>{
  for (const change of [{version:'1'},{version:0},{version:2},{version:null},{format:'RouteLab'},
    {graph:42},{graph:'RouteLab 2'},{graph:graph.replace('passage A B 7','passage A B 0')},
    {graph:graph.replace('room A','room X')},{graph:'\uFEFF'+graph},{graph:graph+'room A\n'}]) {
    assert.throws(()=>openDocument(pack({...envelope,...change})))
  }
  for (const bytes of [pack([]),pack({}),pack(null),pack(envelope).slice(0,-1),
    Uint8Array.of(123,255,125),Uint8Array.of(239,187,191,...pack(envelope)),
    Uint8Array.of(32,...pack(envelope))]) assert.throws(()=>openDocument(bytes))
})

test('CB-06 graph and wrapper byte caps apply independently',()=>{
  const cap=327680
  for(const length of [-1,NaN,Infinity,1.5,cap+1]) assert.throws(()=>checkSize(length),/size/)
  const full=new Uint8Array(cap).fill(32)
  full.set(pack(envelope))
  assert.deepEqual(openDocument(full),{doc,layout:geometry})
  assert.throws(()=>openDocument(new Uint8Array(cap+1)),/size/)
  assert.throws(()=>openDocument(new Uint8Array(limits.bytes+1)),/size/)
  assert.throws(()=>openDocument(pack({...envelope,graph:'a'.repeat(limits.bytes+1)})),/size/)
})
