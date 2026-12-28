const icons: Record<string,string> = {
  logo:'M4 18V8a4 4 0 0 1 4-4h8M8 20h8a4 4 0 0 0 4-4V6M4 18 20 6M1 18a3 3 0 1 0 6 0 3 3 0 1 0-6 0M17 6a3 3 0 1 0 6 0 3 3 0 1 0-6 0',
  open:'M2 19V5h8l2 3h9v3M2 19l3-8h17l-3 8Z',
  down:'M12 3v12m-5-5 5 5 5-5M4 15v5h16v-5', plus:'M5 12h14M12 5v14',
  play:'M6 4v16l13-8Z',
  edit:'M4 20l1-5L17 3l4 4L9 19Z M14 6l4 4', minus:'M5 12h14',
  passage:'M3 14h6v6H3ZM15 4h6v6h-6ZM9 15l6-6',
  room:'M3 4h18v16H3ZM12 8v8m-4-4h8', list:'M8 5h13M8 12h13M8 19h13M3 5h1M3 12h1M3 19h1',
  rail:'M3 4h18v16H3ZM10 4v16m4-11 3 3-3 3',collapse:'M3 4h18v16H3ZM10 4v16m7-11-3 3 3 3',
  close:'M6 6l12 12M6 18 18 6',right:'M4 12h16m-6-6 6 6-6 6',
  new:'M5 3h9l5 5v13H5ZM14 3v6h5M9 14h6m-3-3v6',
  paste:'M8 5H4v16h16V5h-4M8 3h8v5H8ZM8 13h8M8 17h5',
  expand:'M4 10V4h6m4 0h6v6m0 4v6h-6m-4 0H4v-6',
  fit:'M3 9V4h5m8 0h5v5m0 6v5h-5m-8 0H3v-5m5-6h8v6H8Z',
  restore:'M4 10h6V4m4 0v6h6m0 4h-6v6m-4 0v-6H4',
  pan:'M12 3v18M3 12h18M9 6l3-3 3 3m-6 12 3 3 3-3M6 9l-3 3 3 3M18 9l3 3-3 3',
  filter:'M3 6h18M6 12h12M9 18h6',sort:'M7 4v16m-4-4 4 4 4-4m2-11h8m-8 5h6m-6 5h3',
  up:'M12 20V4m-5 5 5-5 5 5',desc:'M12 4v16m-5-5 5 5 5-5',
  sortBoth:'M8 9l4-4 4 4m-8 6 4 4 4-4',tick:'M5 12l4 4L19 6'
}

export const icon = (name: string) => '<svg viewBox="0 0 24 24" class="icon" aria-hidden="true"><path d="'+icons[name]+'"/></svg>'
export const el = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T
export const button = (id: string) => el<HTMLButtonElement>(id)
export const choice = (id: string) => el<HTMLSelectElement>(id)
export const fmt = (n: number) => n.toLocaleString('en-US')
export const label = (key: string) => key.replace(':','–')
export const say = (text: string) => { el('live').textContent = text }
export const incident = (key: string, id: string) => key.split(':').includes(id)
export const valueOf = (target: EventTarget | null) => target instanceof Element ?
  target.closest('[data-value]')?.getAttribute('data-value') : null

export function showInside(box: HTMLElement, selector: string, top = 0) {
  const selected = box.querySelector(selector)
  if (!selected) return
  const rect = selected.getBoundingClientRect()
  const outer = box.getBoundingClientRect()
  if (rect.top < outer.top + top || rect.bottom > outer.bottom) {
    box.scrollTop += rect.top - outer.top - (outer.height - rect.height) / 2
  }
}
