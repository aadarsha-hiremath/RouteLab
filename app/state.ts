import { encode } from '../src/codec.ts'
import type { Project } from '../src/domain.ts'
import type { Summary } from '../src/resilience.ts'
import type { Result } from '../src/search.ts'
import { empty, snapshot } from './editor.ts'
import { keyOf, verifyReply } from './protocol.ts'
import type { Job } from './protocol.ts'
import type { Jobs, Failure } from './jobs.ts'

const failures: Record<Failure,string> = {
  startup: 'Could not start the worker.', send: 'Could not send the request.',
  transport: 'Worker stopped unexpectedly.', decode: 'Could not decode the reply.',
  timeout: 'Calculation timed out.', unsupported: 'This browser cannot start a worker.',
}

// Each one-shot delay returns its own cancellation ticket.
function delay(start:()=>void, ms:number) {
  const timer = setTimeout(start,ms)
  return () => clearTimeout(timer)
}

// The editor and validator canonicalize room order and undirected passages.
function sameQuery(a: Project, b: Project) {
  return a.entry === b.entry && a.objective === b.objective &&
    a.rooms.length === b.rooms.length && a.rooms.every((id,i) => id === b.rooms[i]) &&
    a.passages.length === b.passages.length && a.passages.every((edge,i) => {
      const other = b.passages[i]!
      return edge.from === other.from && edge.to === other.to && edge.cost === other.cost
    })
}

export class Workspace {
  draft = empty
  valid: Project | undefined
  lastValid: Project | undefined
  revision = 0 // Mathematical identity used by Jobs and Diagram.
  documentRevision = 0
  private cleanRevision = 0
  selection = ''
  selectionIntent = 0
  summary: Summary | undefined
  detail: Result | undefined
  active: Job | undefined
  message = ''
  retry: Job['op'] | undefined
  automatic = false
  waiting: Job['op'] | undefined
  private cancelDelay: (()=>void) | undefined
  private readonly after: typeof delay
  private paused = false
  private autoRun = false
  private sequence = 0
  private readonly jobs: Jobs
  private readonly render: () => void

  constructor(jobs: Jobs, render: () => void, after = delay) {
    this.jobs = jobs
    this.render = render
    this.after = after
  }

  get dirty() { return this.documentRevision !== this.cleanRevision }
  get complete() { return this.summary?.status === 'complete' ? this.summary : undefined }
  get row() { return this.complete?.rows.find(r => keyOf(r.passage) === this.selection) }

  setAutomatic(on:boolean) {
    this.automatic = on
    if (!on && (this.waiting || this.autoRun)) this.cancel()
  }

  pause(on:boolean) {
    if (this.paused===on) return
    this.paused = on
    if (this.waiting) this.schedule(this.waiting)
  }

  private clearQueue() {
    const cancel = this.cancelDelay
    this.cancelDelay = undefined
    this.waiting = undefined
    cancel?.()
  }

  private schedule(op:Job['op']) {
    this.clearQueue()
    this.waiting = op
    this.message = op==='summary'?'Waiting to check passages…':'Waiting to compare this closure…'
    if (this.paused) return
    // Keep identity only. Serialize the current validated graph at dispatch.
    const revision = this.revision
    const ticket = this.after(()=>{
      if (this.cancelDelay!==ticket || this.revision!==revision || this.paused ||
          !this.automatic || !this.valid || this.waiting!==op) return
      if (op==='summary') this.run(true)
      else this.inspect(true)
    },400)
    this.cancelDelay = ticket
  }

  private stop() {
    this.clearQueue()
    this.autoRun = false
    this.active = undefined
    this.jobs.cancel()
    this.retry = undefined
    this.message = ''
    this.detail = undefined
  }

  // A clean commit replaces the document even when its bytes are identical.
  commit(doc: Project, selection = '', edit = true, check = false, prepareView?: () => void) {
    const valid = snapshot(doc)
    const next = valid ?? doc
    const invalidate = !edit || !sameQuery(this.draft,next)
    // Stage geometry only after successful validation and before the first paint.
    if (invalidate) prepareView?.()
    if (invalidate || this.draft.title !== next.title) {
      this.documentRevision++
      if (!edit) this.cleanRevision = this.documentRevision
      this.draft = next
      this.valid = valid
      if (!edit || valid) this.lastValid = valid
    }
    if (!invalidate) {
      if (check && valid && !this.active) return this.run()
      return this.render()
    }

    this.stop()
    this.revision++
    this.summary = undefined
    this.selection = selection
    this.message = valid ? 'Check passages to update the comparison.' :
      doc.rooms.length < 2 ? 'Add at least two rooms.' : 'Choose entry and objective rooms.'
    if (valid && check) return this.run()
    if (edit && valid && this.automatic) this.schedule('summary')
    this.render()
  }

  layoutChanged() {
    this.documentRevision++
    this.render()
  }

  select(value: string) {
    this.selectionIntent++
    if (value === this.selection) return this.render()
    this.selection = value
    if (this.active?.op === 'summary') return this.render()
    if (this.summary) this.stop()
    if (this.row) this.inspect()
    else this.render()
  }

  run(automatic = false) {
    if (!this.valid) return
    this.stop()
    this.autoRun = automatic
    this.summary = undefined
    this.start({ op: 'summary' })
  }

  inspect(automatic = false) {
    const row = this.row
    if (!row) return
    this.stop()
    if (row.outcome === 'intact') {
      this.detail = this.complete!.baseline
      this.render()
    } else {
      this.autoRun = automatic
      this.start({ op: 'detail', key: this.selection })
    }
  }

  cancel() {
    const op = this.waiting ?? this.active?.op
    if (!op) return
    this.stop()
    this.retry = op
    this.message = op === 'summary' ? 'Analysis cancelled.' : 'Comparison cancelled.'
    this.render()
  }

  private start(operation: { op: 'summary' } | { op: 'detail'; key: string }) {
    const doc = this.valid!
    const job: Job = { ...operation, id: ++this.sequence, revision: this.revision,
      version: 1, entry: doc.entry, objective: doc.objective }
    this.active = job
    this.message = job.op === 'summary' ? 'Checking passages…' : 'Checking this closure…'
    this.render()
    this.jobs.start({ ...job, bytes: encode(doc) }, event => {
      // Verify against the submitted snapshot even if its title has since changed.
      if (this.active !== job || this.revision !== job.revision
        || (job.op === 'detail' && this.selection !== job.key)) return
      const automatic = this.autoRun
      this.autoRun = false
      this.active = undefined
      this.message = ''
      try {
        const result = 'failure' in event ? 'resource' : verifyReply(job, doc, event.data, this.row)
        if (result === 'resource') {
          this.retry = job.op
          this.message = 'failure' in event ? failures[event.failure] : 'Insufficient worker resources.'
        } else if (result.status === 'complete' || result.status === 'no-baseline') {
          this.summary = result
        } else this.detail = result
      } catch {
        this.summary = this.detail = undefined
        this.retry = 'summary'
        this.message = 'Inconsistent analysis discarded.'
      }
      if (job.op === 'summary' && this.row) {
        if (automatic && this.paused && this.row.outcome!=='intact') this.schedule('detail')
        else return this.inspect(automatic)
      }
      this.render()
    })
  }
}
