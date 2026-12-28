import type { Project } from '../src/domain.ts'
import { pairKey } from '../src/domain.ts'
import { sample } from './editor.ts'
import { keyOf } from './protocol.ts'
import type { Workspace } from './state.ts'
import { el, button, fmt, label, incident, valueOf } from './ui.ts'

import type { Layout, Point } from './document.ts'
const portrait = matchMedia('(max-width:640px)')
const exampleKeys = new Set(sample.passages.map(keyOf))
const illustration = (d: Project) => d.rooms.join() === sample.rooms.join()
  && sample.passages.every(p => d.passages.some(q => keyOf(q) === keyOf(p)))
  && d.passages.every(p => exampleKeys.has(keyOf(p)) || keyOf(p) === 'E:T')

// Only the approved sample has a custom arrangement. Dimensions never depend on weights.
function layout(d: Project) {
  const vertical = portrait.matches
  if (illustration(d)) {
    const locations: Record<string,Point> = vertical
      ? {S:[122,75],X:[270,75],A:[39,178],B:[205,178],C:[122,281],E:[274,359],D:[122,437],T:[122,556]}
      : {S:[76,195],A:[216,85],B:[216,303],C:[366,195],D:[584,195],E:[475,59],T:[753,195],X:[76,309]}
    return {w:vertical?340:830,h:vertical?625:373, points:new Map(Object.entries(locations)), example:true}
  }
  const points = new Map<string,Point>()
  const n = d.rooms.length
  if (!n) return {w:vertical?340:830,h:vertical?625:373,points,example:false}
  const cols = Math.max(1,Math.min(n,Math.ceil(Math.sqrt(n * (vertical ? .55 : 1.7)))))
  const rows = Math.ceil(n / cols)
  const w = Math.max(360,cols*150), h = Math.max(250,rows*138)
  d.rooms.forEach((id,i) => {
    if (n <= 10) {
      const angle = Math.PI + 2*Math.PI*i/n + (vertical ? Math.PI/2 : 0)
      points.set(id,[w/2+(w/2-60)*Math.cos(angle),h/2+(h/2-58)*Math.sin(angle)])
    } else {
      const row = Math.floor(i/cols)
      const col = row%2 ? cols-1-i%cols : i%cols
      points.set(id,[Math.round((col+.5)*150+12*Math.sin(i*7)),Math.round((row+.5)*138+10*Math.cos(i*5))])
    }
  })
  return {w,h,points,example:false}
}

function links(path: readonly string[] = []) {
  return new Set(path.slice(1).map((id,i)=>pairKey(path[i]!,id)))
}

export class Diagram {
  private state: Workspace
  geometry: ReturnType<typeof layout>
  private svg = document.querySelector<SVGSVGElement>('#drawing')!
  private viewport = el('viewport')
  private zoom = 1
  private dx = 0
  private dy = 0
  private roomLayout = ''
  private drawnState = new WeakMap<SVGGElement,string>()
  private lastLinks = ''
  private painted: undefined | {
    revision: number, vertical: boolean, selection: string,
    complete: Workspace['complete'], detail: Workspace['detail']
  }
  pan = false
  pick = (key:string) => this.state.select(key)
  refresh = () => {}
  private pinned = false
  custom = false

  resetLayout(saved?:Layout,doc=this.state.draft) {
    this.custom = this.pinned = !!saved
    if (saved) this.geometry = {...saved,example:illustration(doc)}
    this.painted = undefined
    this.fit()
  }

  free([x,y]:Point, except='') {
    for (const [id,[u,v]] of this.geometry.points) {
      if (except!==id && Math.hypot(x-u,y-v)<78) return false
    }
    return true
  }

  suggest():Point {
    const {w,h} = this.geometry
    for (let y=64;y<=h-52;y+=84) {
      for (let x=55;x<=w-50;x+=84) if (this.free([x,y])) return [x,y]
    }
    return [55,h+48]
  }

  // Keep drawing state separate from Project, including during rename.
  position(id:string, point:Point, manual=true) {
    const g = this.geometry
    const current = g.points.get(id)
    if (current && current[0]===point[0] && current[1]===point[1]) return false
    if (point[1]>g.h) g.h = point[1]+50
    g.points.set(id,point)
    if (manual) this.custom = true
    this.pinned = true
    this.painted = undefined
    return true
  }

  preserve(next:Project, old='', name='') {
    const points = this.geometry.points
    if (old && points.has(old)) this.position(name,points.get(old)!,false)
    const retained = new Set(next.rooms)
    for (const id of points.keys()) if (!retained.has(id)) points.delete(id)
    for (const id of next.rooms) if (!points.has(id)) this.position(id,this.suggest(),false)
    this.pinned = true
    if (!points.size) this.resetLayout()
  }

  constructor(state: Workspace) {
    this.state = state
    this.geometry = layout(state.draft)
    button('more').onclick = () => this.scale(1.25)
    button('less').onclick = () => this.scale(.8)
    button('pan').onclick = () => this.togglePan()
    button('fit').onclick = () => this.fit()
    this.svg.innerHTML = '<g id="edges"></g><g id="rooms"></g><g id="preview" aria-hidden="true"></g><g id="handles" aria-hidden="true"></g>'
    portrait.onchange = () => {
      const {w,h} = this.geometry
      const next = this.pinned ? this.geometry : layout(this.state.draft)
      this.dx *= next.w/w
      this.dy *= next.h/h
      this.draw()
      this.refresh()
    }
    this.viewport.onkeydown = e => {
      const value = valueOf(e.target)
      const step = 55/this.zoom
      if (e.key === 'ArrowUp') this.dy -= step
      else if (e.key === 'ArrowDown') this.dy += step
      else if (e.key === 'ArrowLeft') this.dx -= step
      else if (e.key === 'ArrowRight') this.dx += step
      else if (e.key === '+' || e.key === '=') this.scale(1.25)
      else if (e.key === '-') this.scale(.8)
      else if (e.key === '0') this.fit()
      else if (value && (e.key === 'Enter' || e.key === ' ')) this.pick(value)
      else return
      e.preventDefault()
      this.apply()
    }
    this.viewport.addEventListener('focusin', e => {
      const value = valueOf(e.target)
      if (!value || !(e.target instanceof Element)) return
      const r = e.target.getBoundingClientRect(), box = this.viewport.getBoundingClientRect()
      if (r.left < box.left+4 || r.right > box.right-4 || r.top < box.top+4 || r.bottom > box.bottom-4) this.center(value)
    })
    let drag: Point | undefined
    let press: Point | undefined
    let pointer: number | undefined
    let moved = false
    this.svg.onpointerdown = e => {
      if (e.button || !e.isPrimary) return
      moved = false
      pointer = e.pointerId
      press = [e.clientX,e.clientY]
      if (!this.pan && (valueOf(e.target) || e.pointerType === 'touch')) return
      this.svg.setPointerCapture(e.pointerId)
      drag = press
    }
    this.svg.onpointermove = e => {
      if (pointer!==e.pointerId || !press) return
      if (Math.hypot(e.clientX-press[0],e.clientY-press[1])>4) moved = true
      if (!drag) return
      const scale = this.svg.getScreenCTM()?.a || 1
      this.dx -= (e.clientX-drag[0])/scale
      this.dy -= (e.clientY-drag[1])/scale
      drag = [e.clientX,e.clientY]
      this.apply()
    }
    const finish = (e?:PointerEvent) => {
      if (e && e.pointerId!==pointer) return
      if (e?.type!=='pointerup') moved = true
      if (pointer!==undefined && this.svg.hasPointerCapture(pointer)) this.svg.releasePointerCapture(pointer)
      pointer = press = drag = undefined
    }
    this.svg.onpointerup = finish
    this.svg.onpointercancel = finish
    this.svg.onlostpointercapture = finish
    window.addEventListener('blur',()=>finish())
    window.addEventListener('pagehide',()=>finish())
    this.svg.onclick = e => {
      if (e.detail && moved) return
      const key = valueOf(e.target)
      if (!this.pan && key) this.pick(key)
    }
  }

  private scale(factor:number) {
    this.zoom = Math.min(this.state.draft.rooms.length > 24 ? 16 : 4, Math.max(.75,this.zoom*factor))
    this.apply()
  }

  togglePan() {
    this.pan = !this.pan
    this.viewport.classList.toggle('pan',this.pan)
    button('pan').setAttribute('aria-pressed',String(this.pan))
  }

  fit() {
    this.zoom = 1
    this.dx = this.dy = 0
    if (this.pan) this.togglePan()
    this.apply()
  }

  centerIfZoomed(key:string) {
    if (this.zoom > 1 || this.dx || this.dy) this.center(key)
  }

  reveal([x,y]:Point) {
    const matrix=this.svg.getScreenCTM()
    if (!matrix) return
    const p=new DOMPoint(x,y).matrixTransform(matrix)
    const r=this.viewport.getBoundingClientRect(), margin=32*matrix.a
    if (p.x>=r.left+margin && p.x<=r.right-margin && p.y>=r.top+margin && p.y<=r.bottom-margin) return
    this.dx=x-this.geometry.w/2
    this.dy=y-this.geometry.h/2
    this.apply()
  }

  center(key:string) {
    const {points,w,h} = this.geometry
    const [a,b] = key.split(':')
    const start = points.get(a!), end = points.get(b || a!)
    if (!start || !end) return
    this.dx = (start[0]+end[0]-w)/2
    this.dy = (start[1]+end[1]-h)/2
    this.apply()
  }

  private apply() {
    const {w,h} = this.geometry
    this.dx = Math.max(-w/2,Math.min(w/2,this.dx))
    this.dy = Math.max(-h/2,Math.min(h/2,this.dy))
    this.svg.setAttribute('viewBox',[(w-w/this.zoom)/2+this.dx,(h-h/this.zoom)/2+this.dy,w/this.zoom,h/this.zoom].join(' '))
    el('percent').textContent = Math.round(this.zoom*100)+'%'
  }

  // Only the ordered controls and endpoint labels determine the room subtree.
  // Delegated handlers read current state, even across document replacements.
  private paintRooms(d: Project, inline: boolean, original: Set<string>, via: Set<string>, geometryChanged: boolean) {
    const {points} = this.geometry
    const layoutKey = [inline,d.entry,d.objective,...points.keys()].join(':')
    const offset = (id:string,y:number) => y<58 || (portrait.matches && id==='T' && y<this.geometry.h-58)?53:-43
    const group = el('rooms')
    const reuse = layoutKey === this.roomLayout
    if (!reuse) {
      this.roomLayout = layoutKey
      let html = ''
      for (const [id,[x,y]] of points) {
        const end = id===d.entry?'Entry':id===d.objective?'Objective':''
        const name = id.length>4?id.slice(0,3)+'…':id
        html += '<g transform="translate('+x+' '+y+')" data-value="'+id+'" role="button" aria-label="Room '+
          id+' '+end+'" tabindex="0"><title>'+id+'</title>'+
          (end?'<circle class="ring" r="31"/>':'')+
          (end&&inline?'<text class="endpoint" y="'+offset(id,y)+'">'+end+'</text>':'')+
          '<circle r="25"/><text y="7" class="'+(name.length>2?'dense-label':'')+'">'+name+'</text></g>'
      }
      group.innerHTML = html
    }
    for (const node of group.querySelectorAll<SVGGElement>('g')) {
      const id = node.dataset.value!
      const end = id===d.entry || id===d.objective
      if (reuse && geometryChanged) {
        const [x,y] = points.get(id)!
        const transform = 'translate('+x+' '+y+')'
        if (node.getAttribute('transform')!==transform) node.setAttribute('transform',transform)
        if (end && inline) {
          const caption = node.querySelector('.endpoint')!
          const top = String(offset(id,y))
          if (caption.getAttribute('y')!==top) caption.setAttribute('y',top)
        }
      }
      const picked = id===this.state.selection
      const cls = 'node'+(end?' end':'')+(picked?' picked':original.has(id)?' original':via.has(id)?' via':'')
      if (this.drawnState.get(node)===cls) continue
      this.drawnState.set(node,cls)
      node.setAttribute('class',cls)
      node.setAttribute('aria-pressed',String(picked))
      if (!end) {
        if (picked) node.insertAdjacentHTML('afterbegin','<circle class="ring" r="31"/>')
        else node.querySelector('.ring')?.remove()
      }
    }
  }

  draw() {
    const {draft:d,revision,complete,selection,detail} = this.state
    const vertical = portrait.matches
    const previous = this.painted
    // Job status and panel visibility alone do not change graph content.
    const geometryChanged = !previous || previous.revision!==revision || previous.vertical!==vertical
    if (!geometryChanged) {
      if (previous.selection===selection && previous.complete===complete && previous.detail===detail) return
    } else if (!this.pinned) this.geometry = layout(d)
    this.painted = {revision,vertical,selection,complete,detail}
    const {points,example} = this.geometry
    const row = this.state.row
    const original = links(complete?.baseline.path)
    const replacement = detail?.status === 'found' ? detail.path : []
    const bypass = links(replacement)
    const dense = d.rooms.length > 24 || d.passages.length > 40
    // Keep endpoint labels in sync with the current pair.
    const inline = (this.custom ? !dense : example) && ['S','T'].includes(d.entry) && ['S','T'].includes(d.objective)
    const control = (key:string,text:string) => ' data-value="'+key+'" role="button" aria-label="'+text+
      '" tabindex="0" aria-pressed="'+(key === selection)+'"'
    let lines='', labels='', focused=''
    const bundles = new Map<string,string[]>()
    // Reserve space for rooms first and the selected cost next. All hidden costs remain in records.
    const reserved = Array.from(points.values())
    const edges = d.passages.slice().sort((a,b)=>Number(keyOf(b)===selection)-Number(keyOf(a)===selection))
    for (const p of edges) {
      const key = keyOf(p)
      const [x,y] = points.get(p.from)!, [u,v] = points.get(p.to)!
      const selected = key === selection, cut = selected && !!row
      const cls = cut?'cut':selected?'selected':original.has(key)?'original':bypass.has(key)?'via':
        incident(key,selection)?'neighbor':''
      const xy = ' x1="'+x+'" y1="'+y+'" x2="'+u+'" y2="'+v+'"'
      if (dense && !selected) {
        if (!bundles.has(cls)) bundles.set(cls,[])
        const bundle = bundles.get(cls)!
        // Bound tessellation of long dashed hub spokes without changing the dash pattern.
        const piece = 'M'+x+' '+y+'L'+u+' '+v
        if (!bundle.length || (cls==='neighbor' && bundle.at(-1)!.length>=120)) bundle.push(piece)
        else bundle[bundle.length-1] += piece
      } else {
        const line = '<g class="link '+cls+'" data-value="'+key+'" aria-hidden="true"><line'+xy+'/><line class="hit"'+xy+'/></g>'
        if (selected) focused = line
        else lines += line
      }
      if (dense && !selected && (d.rooms.length > 100 || !cls)) continue
      const price = p.cost > 999 ? '…' : String(p.cost)
      const size = (cut?54:32)+(price.length-1)*10
      for (const fraction of [.5,.38,.62,.25,.75,.15,.85]) {
        const cx = x+(u-x)*fraction, cy = y+(v-y)*fraction
        if (reserved.some(([a,b])=>Math.abs(a-cx)<size/2+32 && Math.abs(b-cy)<44)) continue
        reserved.push([cx,cy])
        labels += '<g class="weight '+cls+'" transform="translate('+cx+' '+cy+')"'+
          control(key,'Passage '+label(key)+', cost '+p.cost+(cut?', simulated closure':''))+'><title>'+
          label(key)+' / cost '+fmt(p.cost)+'</title><rect x="'+(-size/2)+'" y="-16" width="'+size+
          '" height="32" rx="6"/><text y="6">'+(cut?'× ':'')+price+'</text></g>'
        break
      }
    }
    this.paintRooms(d,inline,new Set(complete?.baseline.path),new Set(replacement),geometryChanged)
    const paths = ['','neighbor','original','via'].flatMap(cls => (bundles.get(cls)??[]).map(path =>
      '<path class="backdrop '+cls+'" d="'+path+'"/>')).join('')
    const markup = paths+lines+focused+labels
    if (this.lastLinks !== markup) el('edges').innerHTML = this.lastLinks = markup
    el('drawing').hidden = !points.size
    el('blank').hidden = !!points.size
    el('graph').classList.toggle('large',dense)
    el('counts').textContent = d.rooms.length+' rooms / '+d.passages.length+' passages'
    el('legend').innerHTML = (complete?'<span>Original route</span>':'')+
      (replacement.length && row?.outcome!=='intact'?'<span class="dashed">Bypass</span>':'')+
      (row?'<span class="cross">Closed '+label(selection)+'</span>':'')+
      '<small>'+(inline?'Numbers show passage cost.':(d.entry?'Entry '+d.entry:'')+(d.objective?' / Objective '+d.objective:'')+
        (dense?' · Zoom or use Level records for costs.':''))+'</small>'
    this.apply()
  }
}
