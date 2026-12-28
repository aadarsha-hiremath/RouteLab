import { test } from 'node:test'
import assert from 'node:assert/strict'
import { encode, decode } from '../src/codec.ts'
import { pairKey } from '../src/domain.ts'
import { empty, endpoint, passage, paste, remove, rename, sample, snapshot, title } from '../app/editor.ts'
import { compute } from '../app/compute.ts'
import { Workspace } from '../app/state.ts'
import { Jobs } from '../app/jobs.ts'
import { verifyReply } from '../app/protocol.ts'
import type { Request } from '../app/protocol.ts'

const job = { version:1, id:1, revision:0, entry:'S', objective:'T', op:'summary' } as const
const request = { ...job, bytes: encode(sample) }

test('AC-01/02/04 edit incomplete records atomically, repair and reopen', () => {
  const one = paste(empty, 'room A')
  assert.deepEqual(rename(empty,'A',''),one)
  assert.equal(snapshot(one), undefined)
  const pair = paste(one, 'passage A B 2\nroom B')
  assert.throws(() => paste(pair, 'entry A'))
  assert.throws(() => paste(pair, 'passage B A 3'))
  assert.throws(() => paste(pair, 'passage A C 1'))
  const valid = endpoint(endpoint(pair,'entry','A'),'objective','B')
  assert.throws(() => endpoint(valid,'entry','B'))
  const renamed = title(rename(valid,'C','A'),'East  <wing>')
  assert.equal(renamed.entry,'C')
  assert.equal(renamed.passages[0]?.to,'C')
  for (const token of ['0','02','1.0','-3','1e4',' 3','1\nroom Z','1000000000']) {
    assert.throws(() => passage(renamed,'B','C',token,'B:C'))
  }
  const fixed = passage(renamed,'B','C','999999999','B:C')
  assert.deepEqual(decode(encode(fixed)), fixed)
  assert.equal(remove(fixed,'C').entry,'')
  assert.equal(remove(fixed,'B').passages.length,0)
  assert.equal(snapshot(remove(fixed,'B')),undefined)
  assert.equal(remove(fixed,'B:C').rooms.length,2)
  assert.equal(title(fixed,'').title,undefined)
})

test('AC-08/09/12 worker envelope, order, cost, witness and reachability checks', () => {
  const reply = compute(request)
  const result = verifyReply(job,sample,reply)
  if (result === 'resource' || result.status !== 'complete') return assert.fail()
  assert.deepEqual(result.rows.map(x => x.outcome), ['disconnected','longer','equal','equal',...Array(5).fill('intact')])
  const rows = result.rows
  for (const change of [{version:2},{extra:0},{id:2},{objective:'X'},{op:'detail'},{revision:2},
    {result:{...result,rows:rows.slice(1)}},{result:{...result,rows:rows.toReversed()}},
    {result:{...result,rows:[...rows.slice(0,-1),rows[0]]}},
    {result:{...result,baseline:{...result.baseline,cost:4.5}}},
    {result:{...result,rows:[rows[0],{...rows[1],delta:0},...rows.slice(2)]}},
    {result:{status:'no-baseline',reachable:['S']}}]) {
    assert.throws(() => verifyReply(job,sample,{...reply,...change}))
  }
  for (const row of rows) {
    const { from,to } = row.passage
    const detail = { ...job, op:'detail', key:pairKey(from,to) } as const
    verifyReply(detail,sample,compute({...detail, bytes:request.bytes}),row)
    assert.throws(() => verifyReply(detail,sample,{...detail,result:{status:'unreachable',reachable:['S','X']}},row))
    assert.throws(() => verifyReply(detail,sample,{...detail,result:{status:'found',path:['S','T'],cost:4}},row))
  }
  assert.throws(() => compute({...request, id:0}))
  assert.throws(() => compute({...request, entry:'X'}))
  assert.throws(() => compute({...request, op:'detail',key:'S:T'}))
  assert.throws(() => compute({...request,bytes:request.bytes.slice(0,-1)}))
})

class Port {
  onmessage: Worker['onmessage'] = null
  onerror: Worker['onerror'] = null
  onmessageerror: Worker['onmessageerror'] = null
  count = 0
  request!: Request
  postMessage(value: Request) { this.request = value }
  terminate() { this.count++ }
  deliver(data = compute(this.request)) { this.onmessage!.call(this as unknown as Worker, new MessageEvent('message',{data})) }
  checked() {
    assert.equal(this.count,1)
    assert.deepEqual([this.onmessage,this.onerror,this.onmessageerror],[null,null,null])
  }
}

function controlledJobs() {
  const ports: Port[] = []
  const jobs = new Jobs(() => {
    ports.at(-1)?.checked()
    const port = new Port()
    ports.push(port)
    return port
  })
  return { jobs, ports, state:new Workspace(jobs,()=>{}) }
}

test('CB-03/04 Automatic and Manual produce identical complete summaries and selected details', t => {
  t.mock.timers.enable({apis:['setTimeout']})
  const changed = rename(sample,'Y','X')
  const analyze = (automatic:boolean) => {
    const {state:s,ports} = controlledJobs()
    s.commit(sample,'',false)
    s.setAutomatic(automatic)
    s.commit(changed,'C:D')
    if (automatic) t.mock.timers.tick(400)
    else s.run()
    s.pause(true)
    ports[0]!.deliver()
    assert.equal(s.waiting,automatic?'detail':undefined)
    if (automatic) {
      t.mock.timers.tick(1000)
      assert.equal(ports.length,1)
      s.pause(false)
      t.mock.timers.tick(399)
      assert.equal(ports.length,1)
      t.mock.timers.tick(1)
    }
    ports[1]!.deliver()
    ports.forEach(p=>p.checked())
    assert.equal(ports.length,2)
    assert.ok(s.complete && s.detail)
    return [s.complete,s.detail]
  }
  assert.deepEqual(analyze(true),analyze(false))
})

test('CB-04 Manual switch ends automatic detail only and explicit Retry uses the current selection', t=>{
  t.mock.timers.enable({apis:['setTimeout']})
  const {state:s,ports} = controlledJobs()
  s.commit(sample,'',false)
  s.setAutomatic(true)
  s.commit(rename(sample,'Y','X'),'C:D')
  t.mock.timers.tick(400)
  ports[0]!.deliver()
  const summary = s.complete
  assert.ok(summary)
  s.setAutomatic(false)
  ports[1]!.checked()
  assert.equal(s.retry,'detail')
  assert.equal(s.complete,summary)
  s.inspect()
  s.setAutomatic(true)
  s.setAutomatic(false)
  ports[2]!.deliver()
  ports[2]!.checked()
  assert.equal(s.detail?.status,'found')
})

test('CB-03/04/05 title before, during and after summary and detail keeps the submitted query', () => {
  const {state:s,ports,jobs} = controlledJobs()
  s.commit(sample,'C:D',false)
  const revision = s.revision
  const start = s.documentRevision
  s.commit(title(sample,'First'))
  assert.equal(s.dirty,true)
  assert.equal(ports.length,0)
  s.run()
  const summaryJob = s.active
  s.commit(title(s.draft,'Second'))
  assert.equal(s.active,summaryJob)
  assert.equal(decode(ports[0]!.request.bytes).title,'First')
  ports[0]!.deliver()
  const detailJob = s.active
  assert.equal(detailJob?.op,'detail')
  s.commit(title(s.draft,'Third'))
  assert.equal(s.active,detailJob)
  ports[1]!.deliver()
  const {summary,detail} = s
  assert.equal(s.complete?.baseline.cost,4)
  assert.equal(detail?.status === 'found' && detail.cost,7)
  s.commit(title(s.draft,''))
  assert.equal(s.summary,summary)
  assert.equal(s.detail,detail)
  assert.equal(s.selection,'C:D')
  assert.equal(s.revision,revision)
  assert.equal(s.documentRevision,start+4)
  assert.equal(s.draft,s.valid)
  assert.equal(s.valid,s.lastValid)
  assert.equal(decode(encode(s.valid!)).title,undefined)
  assert.equal(jobs.active,false)
  assert.equal(ports.length,2)
  ports.forEach(p=>p.checked())
})

test('CB-03/05 canonical no-ops and rejected edits leave clean and dirty results intact', () => {
  const {state:s,ports} = controlledJobs()
  s.commit(sample,'',false)
  s.run()
  const pending = s.active
  s.commit(passage(sample,'D','C','1','C:D'))
  assert.equal(s.active,pending)
  ports[0]!.deliver()
  const {summary,revision,documentRevision,valid} = s
  assert.ok(summary)
  s.commit(title(sample,sample.title!))
  s.commit(endpoint(sample,'entry',sample.entry))
  s.commit(rename(sample,'X','X'))
  s.commit({...sample,rooms:sample.rooms.toReversed(),passages:sample.passages.toReversed()})
  assert.throws(()=>s.commit({...sample,entry:sample.objective}))
  assert.throws(()=>s.commit(title(sample,' invalid')))
  assert.throws(()=>s.commit(passage(sample,'C','D','0','C:D')))
  assert.equal(s.valid,valid)
  assert.equal(s.dirty,false)
  assert.equal(s.documentRevision,documentRevision)
  s.commit(title(sample,'Changed'))
  s.commit(s.draft)
  assert.equal(s.documentRevision,documentRevision+1)
  assert.equal(s.revision,revision)
  assert.equal(s.dirty,true)
  assert.equal(s.summary,summary)
  ports[0]!.checked()
})

test('CB-03/04 rapid manual changes invalidate once each and never run an incomplete draft', () => {
  const {state:s,ports,jobs} = controlledJobs()
  s.commit(sample,'',false)
  s.run()
  const old = ports[0]!
  const late = old.onmessage!.bind(old as unknown as Worker)
  const cost = passage(sample,'D','C','2','C:D')
  const moved = passage(cost,'D','S','2','C:D')
  const renamed = rename(moved,'Y','X')
  const pair = endpoint(renamed,'objective','B')
  for (const doc of [cost,moved,renamed,pair,remove(pair,'S')]) {
    const {revision,documentRevision} = s
    s.commit(doc)
    assert.equal(s.revision,revision+1)
    assert.equal(s.documentRevision,documentRevision+1)
    assert.equal(jobs.active,false)
    assert.equal(s.summary,undefined)
    assert.equal(s.detail,undefined)
  }
  s.run()
  late(new MessageEvent('message',{data:compute(old.request)}))
  assert.equal(ports.length,1)
  assert.equal(s.valid,undefined)
  assert.deepEqual(s.lastValid,pair)
  assert.equal(s.summary,undefined)
  s.commit(empty,'',false)
  assert.equal(s.lastValid,undefined)
  assert.equal(s.dirty,false)
  old.checked()
})

test('CB-04 canceled worker callbacks cannot cross document owners even at matching IDs and revisions', t => {
  t.mock.timers.enable({apis:['setTimeout']})
  const {state:first,ports,jobs} = controlledJobs()
  first.commit(sample,'',false)
  first.run()
  const old = ports[0]!
  const receive = old.onmessage!.bind(old as unknown as Worker)
  const fail = old.onerror!.bind(old as unknown as Worker)
  const corrupt = old.onmessageerror!.bind(old as unknown as Worker)
  first.cancel()
  assert.equal(first.retry,'summary')
  const next = new Workspace(jobs,()=>{})
  next.commit(passage(sample,'D','C','2','C:D'),'',false)
  next.run()
  const active = next.active
  assert.equal(active?.revision,old.request.revision)
  assert.equal(active?.id,old.request.id)
  receive(new MessageEvent('message',{data:compute(old.request)}))
  receive(new MessageEvent('message',{data:{...active,progress:0.5}}))
  fail(new Event('error') as ErrorEvent)
  corrupt(new MessageEvent('messageerror'))
  assert.equal(next.active,active)
  assert.equal(next.summary,undefined)
  assert.equal(next.retry,undefined)
  assert.equal(ports[1]!.count,0)
  next.cancel()
  next.commit(title(next.draft,'Retry this'))
  assert.equal(next.retry,'summary')
  next.run()
  ports[2]!.deliver()
  t.mock.timers.tick(10_001)
  assert.equal(next.complete?.baseline.cost,5)
  assert.equal(next.retry,undefined)
  assert.equal(jobs.active,false)
  ports.forEach(p=>p.checked())
})

test('CB-04/05 identical replacement revokes active detail, selection, results and dirty state', () => {
  const {state:s,ports,jobs} = controlledJobs()
  s.commit(sample,'C:D',false)
  s.run()
  ports[0]!.deliver()
  s.commit(title(sample,'Current'))
  const {revision,documentRevision} = s
  const detail = ports[1]!
  const late = detail.onmessage!.bind(detail as unknown as Worker)
  s.commit(s.draft,'',false)
  late(new MessageEvent('message',{data:compute(detail.request)}))
  assert.equal(s.revision,revision+1)
  assert.equal(s.documentRevision,documentRevision+1)
  assert.equal(s.selection,'')
  assert.equal(s.dirty,false)
  assert.equal(s.summary,undefined)
  assert.equal(s.detail,undefined)
  assert.equal(jobs.active,false)
  ports.forEach(p=>p.checked())
})

test('AC-11/12 supersession, edit, stale callbacks, intact reuse, detail transport and integrity', () => {
  const ports: Port[] = []
  const jobs = new Jobs(() => { const p = new Port(); ports.push(p); return p })
  const state = new Workspace(jobs,()=>{})
  state.commit(sample,'C:D',false)
  state.run()
  const old = ports[0]!
  const late = old.onmessage!.bind(old as unknown as Worker)
  const fail = old.onerror!.bind(old as unknown as Worker)
  state.run()
  old.checked()
  ports[1]!.deliver()
  state.select('S:X')
  ports[2]!.checked()
  assert.equal(state.detail,state.complete?.baseline)
  late(new MessageEvent('message',{data:compute(old.request)}))
  fail(new Event('error') as ErrorEvent)
  assert.equal(state.complete?.rows.length,9)
  state.select('C:D')
  ports.at(-1)!.onmessageerror!.call(old as unknown as Worker,new MessageEvent('messageerror'))
  assert.equal(state.retry,'detail')
  assert.ok(state.summary)
  state.inspect()
  ports.at(-1)!.deliver({...job,error:'integrity'})
  assert.equal(state.summary,undefined)
  state.run()
  state.commit(rename(sample,'Y','X'))
  late(new MessageEvent('message',{data:compute(old.request)}))
  assert.equal(state.summary,undefined)
  assert.equal(jobs.active,false)
  state.run()
  state.cancel()
  state.cancel()
  state.run()
  state.commit(empty,'',false)
  ports.forEach(p=>p.checked())
})

test('AC-11 constructor, handler, send, worker error, timeout and cleanup', async () => {
  for (const mode of ['startup','handler','send','transport','timeout']) {
    const p = new Port()
    const jobs = new Jobs(() => {
      if (mode === 'startup') throw Error()
      if (mode === 'handler') Object.defineProperty(p,'onerror',{set(){throw Error()},get(){return null}})
      if (mode === 'send') p.postMessage = () => {throw Error()}
      return p
    },5)
    const result = new Promise(resolve=>jobs.start(request,resolve))
    if (mode === 'transport') p.onerror!.call(p as unknown as Worker,new Event('error') as ErrorEvent)
    assert.deepEqual(await result,{failure:mode === 'handler' ? 'startup' : mode})
    assert.equal(jobs.active,false)
    if (mode !== 'startup') p.checked()
  }
})
