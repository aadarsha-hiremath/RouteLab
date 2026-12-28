import { compute } from './compute.ts'
import type { Request, Reply } from './protocol.ts'

self.onmessage = (event: MessageEvent<Request>) => {
  let reply: Reply
  try {
    reply = compute(event.data)
  } catch {
    const { bytes: _, ...job } = event.data
    reply = { ...job, error: 'integrity' }
  }
  self.postMessage(reply)
}
self.onmessageerror = () => { throw new Error('Request decoding failed') }
