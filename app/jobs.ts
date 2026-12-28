import type { Request } from './protocol.ts'

type Port = Pick<Worker, 'onmessage' | 'onerror' | 'onmessageerror' | 'postMessage' | 'terminate'>
export type Failure = 'startup' | 'send' | 'transport' | 'decode' | 'timeout' | 'unsupported'
export type Terminal = { data: unknown } | { failure: Failure }

export class Jobs {
  private end?: (event?: Terminal) => void
  private readonly create: () => Port
  private readonly timeout: number

  constructor(create: () => Port, timeout = 10_000) {
    this.create = create
    this.timeout = timeout
  }

  get active() { return !!this.end }
  cancel() { this.end?.() }

  start(request: Request, done: (event: Terminal) => void) {
    this.cancel()
    let worker: Port | undefined
    let timer: ReturnType<typeof setTimeout> | undefined
    const finish = (event?: Terminal) => {
      if (this.end !== finish) return
      delete this.end
      clearTimeout(timer)
      if (worker) {
        for (const name of ['onmessage','onerror','onmessageerror'] as const) {
          try { worker[name] = null } catch { /* Startup may have failed on this same setter. */ }
        }
        try { worker.terminate() } catch { event = { failure: 'transport' } }
        worker = undefined
      }
      if (event) done(event)
    }
    this.end = finish
    let failure: Failure = 'startup'
    try {
      worker = this.create()
      worker.onmessage = event => finish({ data: event.data })
      worker.onerror = event => {
        event.preventDefault()
        finish({ failure: 'transport' })
      }
      worker.onmessageerror = () => finish({ failure: 'decode' })
      timer = setTimeout(() => finish({ failure: 'timeout' }), this.timeout)
      failure = 'send'
      worker.postMessage(request, [request.bytes.buffer as ArrayBuffer])
    } catch (error) {
      finish({ failure: error instanceof ReferenceError ? 'unsupported' : failure })
    }
  }
}
