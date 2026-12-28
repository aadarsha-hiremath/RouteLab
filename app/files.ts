import { checkSize, openDocument, saveDocument } from './document.ts'
import type { Layout, Opened } from './document.ts'
import { InputError, limits } from '../src/domain.ts'
import type { Project } from '../src/domain.ts'

export class Files {
  private reader: FileReader | undefined
  private url = ''
  private timer = 0

  get loading() { return !!this.reader }
  get downloading() { return !!this.url }

  abort() {
    const reader = this.reader
    if (!reader) return
    this.reader = undefined
    reader.onload = reader.onerror = reader.onabort = null
    if (reader.readyState === 1) reader.abort()
  }

  read(file: File, revision: () => number, confirm: () => boolean,
    accept: (opened: Opened) => void, reject: (error: unknown) => void) {
    this.abort()
    const start = revision()
    const read = (prefix:boolean) => {
      let reader:FileReader
      try { reader = this.reader = new FileReader() }
      catch (error) { reject(error); return }
      const current = () => this.reader === reader && revision() === start
      const fail = (error?: unknown) => {
        const report = current()
        if (this.reader === reader) this.abort()
        if (report) reject(error)
      }
      reader.onerror = reader.onabort = () => fail()
      reader.onload = () => {
        if (!current()) return fail()
        try {
          if (!(reader.result instanceof ArrayBuffer) || reader.result.byteLength !== (prefix?1:file.size)) return fail()
          const bytes = new Uint8Array(reader.result)
          if (prefix) {
            if (bytes[0]!==123) throw new InputError('size','bytes')
            this.abort()
            return read(false)
          }
          const doc = openDocument(bytes)
          const allowed = confirm()
          if (!current()) return fail()
          this.abort()
          if (allowed) accept(doc)
          else reject('declined')
        } catch (error) { fail(error) }
      }
      try { reader.readAsArrayBuffer(prefix ? file.slice(0,1) : file) }
      catch (error) { fail(error) }
    }
    try {
      checkSize(file.size)
      read(file.size>limits.bytes)
    } catch (error) {
      this.abort()
      reject(error)
    }
  }

  download(doc: Project, released: () => void, layout?:Layout) {
    if (this.url) return
    const link = document.createElement('a')
    try {
      const bytes = saveDocument(doc,layout)
      const data = bytes.buffer instanceof ArrayBuffer ? new Uint8Array(bytes.buffer,bytes.byteOffset,bytes.byteLength) : Uint8Array.from(bytes)
      this.url = URL.createObjectURL(new Blob([data], { type: 'application/octet-stream' }))
      link.href = this.url
      link.download = layout?'level-with-layout.routelabx':'level.routelab'
      document.body.append(link)
      link.click()
      // Leave 500 ms for foreground scheduling within the 5 s release deadline.
      this.timer = window.setTimeout(() => { this.release(); released() }, 4500)
    } catch (error) {
      this.release()
      throw error
    } finally { link.remove() }
  }

  release() {
    window.clearTimeout(this.timer)
    if (this.url) URL.revokeObjectURL(this.url)
    this.url = ''
  }
}
