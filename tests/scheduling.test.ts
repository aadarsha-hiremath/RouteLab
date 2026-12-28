import {test} from 'node:test'
import assert from 'node:assert/strict'
import {decode} from '../src/codec.ts'
import {endpoint,passage,remove,rename,sample,title} from '../app/editor.ts'
import {Jobs} from '../app/jobs.ts'
import {Workspace} from '../app/state.ts'
import type {Request} from '../app/protocol.ts'

// Inject a one-shot clock that can replay cancelled callbacks out of order.
function setup() {
  let time=0
  const started:{time:number,request:Request}[]=[]
  const alarms:{due:number,fire:()=>void,live:boolean}[]=[]
  const after=(fire:()=>void,ms:number)=>{
    assert.equal(ms,400)
    assert.ok(alarms.every(a=>!a.live))
    const alarm={due:time+ms,fire,live:true}
    alarms.push(alarm)
    return ()=>{alarm.live=false}
  }
  const advance=(ms:number)=>{
    time+=ms
    for (const alarm of alarms) if (alarm.live && alarm.due<=time) {
      alarm.live=false
      alarm.fire()
    }
  }
  let live=0
  const jobs=new Jobs(()=>{
    assert.equal(++live,1)
    return {onmessage:null,onmessageerror:null,onerror:null,
      postMessage(request:Request){started.push({time,request})},
      terminate(){assert.equal(--live,0)}}
  })
  const s=new Workspace(jobs,()=>{},after)
  s.commit(sample,'',false)
  assert.equal(s.automatic,false)
  s.setAutomatic(true)
  assert.equal(s.dirty,false)
  return {s,advance,alarms,started,live:()=>live}
}
const cost=(n:number)=>passage(sample,'C','D',String(n),'C:D')

test('CB-03 399 ms idle, 400 ms exactly one start, edits at 399 restart the full window',()=>{
  const {s,advance,alarms,started,live}=setup()
  s.commit(cost(2))
  advance(399)
  assert.equal(started.length,0)
  advance(1)
  assert.deepEqual(started.map(a=>a.time),[400])
  for (const n of [3,4,5,6]) {
    s.commit(cost(n))
    assert.equal(live(),0)
    advance(399)
    assert.equal(started.length,1)
  }
  alarms.slice(0,-1).forEach(a=>a.fire())
  assert.equal(started.length,1)
  advance(1)
  assert.deepEqual(started.map(a=>a.time),[400,1997])
  assert.deepEqual(decode(started[1]!.request.bytes),cost(6))
  advance(900)
  assert.equal(started.length,2)
  s.cancel()
  assert.equal(live(),0)
})

test('CB-03 Cancel, Manual, replacement and invalidation revoke every ticket, even on late delivery',()=>{
  for (const action of ['cancel','manual','replace','incomplete']) {
    const {s,alarms,advance,started}=setup()
    s.commit(cost(2))
    advance(399)
    if (action==='cancel') s.cancel()
    if (action==='manual') s.setAutomatic(false)
    if (action==='replace') s.commit(s.draft,'',false)
    if (action==='incomplete') {
      s.commit(remove(sample,'S'))
      assert.equal(s.valid,undefined)
      s.run()
    }
    s.setAutomatic(true)
    advance(1000)
    alarms[0]!.fire()
    assert.equal(s.waiting,undefined)
    assert.ok(alarms.every(a=>!a.live))
    assert.equal(started.length,0)
  }
})

test('CB-03 explicit checks immediately consume same-query and changed-query intents once',()=>{
  const {s,started,alarms,advance}=setup()
  s.commit(cost(2))
  advance(10)
  s.run()
  assert.equal(started.length,1)
  s.commit(cost(3))
  s.commit(cost(3),'',true,true)
  s.commit(cost(4),'',true,true)
  s.commit(title(s.draft,'Title only'),'',true,true)
  assert.deepEqual(started.map(a=>a.time),[10,10,10])
  s.setAutomatic(false)
  assert.equal(s.active?.op,'summary')
  alarms.forEach(a=>a.fire())
  assert.equal(started.length,3)
  s.cancel()
})

test('CB-03 unchanged, title, visual and rejected edits cannot schedule or renew a delay',()=>{
  const {s,alarms,advance,started}=setup()
  s.commit(passage(sample,'D','C','1','C:D'))
  s.commit(title(sample,'Metadata'))
  s.layoutChanged()
  s.select('S')
  assert.throws(()=>s.commit({...sample,objective:sample.entry}))
  assert.equal(alarms.length,0)
  s.commit(endpoint(sample,'entry','B'))
  advance(399)
  s.layoutChanged()
  s.commit(title(s.draft,'New title'))
  s.commit(s.draft)
  assert.equal(alarms.length,1)
  advance(1)
  assert.equal(decode(started[0]!.request.bytes).title,'New title')
  s.cancel()
})

test('CB-03 paused edits retain one intent without running a timer, resume with a fresh ticket',()=>{
  const {s,alarms,advance,started}=setup()
  s.commit(cost(2))
  advance(399)
  s.pause(true)
  s.commit(rename(sample,'Y','X'))
  advance(800)
  assert.ok(alarms.every(a=>!a.live))
  s.pause(false)
  advance(399)
  alarms[0]!.fire()
  assert.equal(started.length,0)
  advance(1)
  assert.equal(started.length,1)
  s.cancel()
})
