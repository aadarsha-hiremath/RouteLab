import type { Project } from '../src/domain.ts'
import { pairKey, limits } from '../src/domain.ts'
import { button, el, fmt, label, say, valueOf } from './ui.ts'
import { keyOf } from './protocol.ts'
import * as edit from './editor.ts'
import type { Workspace } from './state.ts'
import type { Diagram } from './diagram.ts'
import type { Point } from './document.ts'

type Actions = {
  render():void
  commit(doc:Project,key:string,check:boolean,oldRoom?:string,point?:Point):void
  remove(key:string):void
  editor(kind:'room'|'passage',old:string):void
  diagnostic(error:unknown):string
  setPair(role:'entry'|'objective',key:string):void
  begin():void
  layoutChanged():void
}
type Tool = 'room'|'connect'|'move'|'cost'|''
type Drag = {pointer:number; start:Point; room:string; link:boolean; moved:boolean}

export function createStudio(state:Workspace, graph:Diagram, actions:Actions) {
  const svg = document.querySelector<SVGSVGElement>('#drawing')!
  const view = el('viewport')
  const tip = el('tip')
  const dock = el('inline')
  let editing=false, guides=false, source='', target='', step=0
  let tool:Tool='', point:Point|undefined, drag:Drag|undefined
  let suppress=false, sampleRevision=-1
  let handleMarkup=''
  const points = () => graph.geometry.points
  const pressed = (id:string,v:boolean) => button(id).setAttribute('aria-pressed',String(v))
  const pending = () => !dock.hidden
  const input = () => el<HTMLInputElement>('draft')
  const hint = (s:string) => { tip.textContent = s }
  const focusGraph = () => view.focus({preventScroll:true})
  const circle = ([x,y]:Point,r=32) => '<circle cx="'+x+'" cy="'+y+'" r="'+r+'"/>'
  const line = ([x,y]:Point,[u,v]:Point) => '<line x1="'+x+'" y1="'+y+'" x2="'+u+'" y2="'+v+'"/>'
  function closeMenu() {
    el('extras').hidden=true
    button('moreTools').setAttribute('aria-expanded','false')
  }
  function clear() {
    interrupt()
    tip.classList.remove('error')
    tip.setAttribute('role','status')
    closeMenu()
    tool=''
    source=target=''
    point=undefined
    dock.hidden=true
    dock.replaceChildren()
    el('preview').replaceChildren()
  }
  function cancel() {
    clear()
    actions.render()
    focusGraph()
    say('Preview cancelled. No changes applied.')
  }
  function mode(edit:boolean) {
    if (pending() && !confirm('Discard the pending edit?')) return
    clear()
    editing=edit
    if (graph.pan) graph.togglePan()
    actions.render()
  }
  function guide(n:number) {
    step=n
    el('tour').hidden=!n
    button('guide').setAttribute('aria-expanded',String(!!n))
    if (!n) return
    const original=state.revision===sampleRevision
    const messages=[
      ['Read a closure','Rooms are stops. A passage connects two rooms and its number is the cost to travel between them. A closure tests one blocked passage without removing it. '+(original?'Try selecting D–T.':state.draft.rooms.length?'Select a passage to inspect it.':'Choose Add room to begin or Open to load a saved level.')],
      ['Compare routes','Travel starts at Entry and ends at Objective. A bypass is another way to get there. Compare the solid original route with any dashed bypass. '+(original?'Predict what closing S–X would do, then select it.':'Use Check passages when your level is ready.')],
      ['Practice safely',original?'Choose Edit graph, then Connect. Pick E and T and try cost 2. Escape discards the preview. Apply & Check changes this level. Ending the guide keeps your edits.':'Choose Edit graph and try placing a Room. Press Escape to discard the preview. To practice on a sample, open RouteLab in another tab and choose Load Foundry Crossing.']
    ]
    const [title,body]=messages[n-1]!
    el('step').textContent=n+' of 3 · '+title
    el('lesson').textContent=body!
    button('next').textContent=n===3?'Finish':'Next'
    button('back').disabled=n===1
  }
  const endGuide=()=>{guide(0);button('guide').focus()}
  button('guide').onclick=()=>{if(step) endGuide();else {guide(1);button('next').focus()}}
  button('next').onclick=()=>step===3?endGuide():guide(step+1)
  button('back').onclick=()=>guide(step-1)
  button('skip').onclick=endGuide
  button('inspect').onclick=()=>mode(false)
  button('editing').onclick=()=>mode(true)
  button('moreTools').onclick=()=>{
    el('extras').hidden=!el('extras').hidden
    button('moreTools').setAttribute('aria-expanded',String(!el('extras').hidden))
  }
  document.addEventListener('click',e=>{
    if (e.target instanceof Element && !e.target.closest('#moreTools,#extras')) closeMenu()
  })
  button('guides').onclick=()=>{
    guides=!guides
    pressed('guides',guides)
    button('guides').textContent=guides?'Guides on':'Guides off'
    hint('Alignment guides '+(guides?'on.':'off.'))
  }
  button('reset').onclick=()=>{
    if (pending()) return
    clear()
    const changed=graph.custom
    graph.resetLayout()
    if (changed) actions.layoutChanged()
    else actions.render()
    button('moreTools').focus()
    hint('Layout reset. Your level and results are unchanged.')
  }

  function overlays() {
    const {w}=graph.geometry
    const handles=el('handles')
    const list=points().size>24?[state.selection]:Array.from(points().keys())
    const markup=editing && !tool && points().size>1 ? list.map(id=>{
      const pos=points().get(id)
      if (!pos) return ''
      const [x,y]=pos
      return '<g data-handle="'+id+'" transform="translate('+(x+(x>w-58?-30:30))+' '+(y+19)+')">'+
        '<title>Connect from '+id+'</title><circle r="15"/><path d="M-6 0H6M0 -6V6"/></g>'
    }).join(''):''
    if (handleMarkup!==markup) handles.innerHTML=handleMarkup=markup
    if (!drag) preview()
  }
  // Pointer updates only touch this transient layer. The inspected graph stays intact.
  function preview(cursor?:Point, moving='', linking='') {
    const p=cursor??point
    const from=linking || (tool==='connect'?source:'')
    const start=points().get(from)
    const dest=cursor ?? points().get(target)
    let html=''
    if (start) {
      html=circle(start,37)
      if (dest) {
        const dx=dest[0]-start[0], dy=dest[1]-start[1]
        const distance=Math.hypot(dx,dy)
        // Leave both room names legible under the draft.
        const inset=32/Math.max(1,distance)
        if (distance>64) html+=line([start[0]+dx*inset,start[1]+dy*inset],[dest[0]-dx*inset,dest[1]-dy*inset])
        html+=circle(dest,36)
      }
    } else if (p) {
      const id=moving || (tool==='move'?source:'')
      const {w,h}=graph.geometry
      if (guides) {
        for (const [name,[x,y]] of points()) {
          if (id===name) continue
          if (x===p[0]) html+=line([x,0],[x,h])
          if (y===p[1]) html+=line([0,y],[w,y])
        }
      }
      if (id) {
        for (const edge of state.draft.passages) {
          if (edge.from===id || edge.to===id) html+=line(points().get(edge.from===id?edge.to:edge.from)!,p)
        }
      }
      html+='<g class="'+(graph.free(p,id)?'ghost':'collision')+'">'+circle(p,26)+
        '<text x="'+p[0]+'" y="'+(p[1]+6)+'">'+(id.slice(0,4)||'+')+'</text></g>'
    }
    el('preview').innerHTML=html
  }
  function sync() {
    pressed('inspect',!editing)
    pressed('editing',editing)
    el('editTools').hidden=!editing
    view.classList.toggle('editing',editing)
    view.classList.toggle('placing',!!tool && tool!=='cost')
    for (const [id,value] of Object.entries({addRoom:'room',addPass:'connect',move:'move'})) {
      pressed(id,tool===value)
    }
    for (const id of ['addRoom','addPass','move','manual','reset','paste','editing']) {
      const count=state.draft.rooms.length
      button(id).disabled=pending() || (id==='move' && !count) ||
        ((id==='addPass'||id==='manual') && count<2) || (id==='addRoom' && count>=limits.rooms)
    }
    el('selection').hidden=pending()
    el('session').hidden=!editing
    el('session').textContent=graph.custom?'Custom layout · export With layout':'Move a room to customize the layout'
    el('blank').hidden=points().size>0 || tool==='room'
    el('drawing').hidden=!el('blank').hidden
    overlays()
    if (pending()) return
    const key=state.selection, d=state.draft
    const edge=d.passages.find(p=>keyOf(p)===key)
    const box=el('selection')
    const title=tool==='connect'?(source?'Connect from '+source:'Connect rooms'):tool==='move'?'Move a room':
      edge?'Passage '+label(key)+' · Cost '+fmt(edge.cost):key?'Room '+key:'Room graph'
    box.innerHTML='<h3>'+title+'</h3>'
    function action(id:string,text:string,run:()=>void) {
      const b=document.createElement('button')
      b.id=id
      b.textContent=text
      b.onclick=run
      box.append(b)
    }
    if (tool) {
      action('cancelTool','Cancel',cancel)
      hint(tool==='connect'?(source?'Choose a different room for the other end.':'Select the first room, then the second.'):'Select a room to move.')
      return
    }
    if (edge) action('changeCost','Edit cost',cost)
    if (key && editing) {
      if (edge) action('changePair','Change rooms',()=>actions.editor('passage',key))
      else {
        action('fromHere','Connect from here',()=>start('connect',key))
        action('moveHere','Move room',()=>start('move',key))
        action('rename','Rename',()=>actions.editor('room',key))
        if (key!==d.entry) action('entryHere','Set entry',()=>actions.setPair('entry',key))
        if (key!==d.objective) action('goalHere','Set objective',()=>actions.setPair('objective',key))
      }
      action('removeHere','Delete',()=>actions.remove(key))
    } else if (key && !edge) action('editSelected','Edit room',()=>mode(true))
    hint(!state.valid?state.message:!editing?'Select a passage on the graph or in the table to compare routes.':
      'Drag a room to move it or pull its + handle to connect. Use Move or Connect for tap and keyboard controls.')
  }

  function bound([x,y]:Point,id='',snap=true):Point {
    const {w,h}=graph.geometry
    if (guides && snap) {
      for (const [key,[u,v]] of points()) {
        if (key===id) continue
        if (Math.abs(x-u)<7) x=u
        if (Math.abs(y-v)<7) y=v
      }
    }
    return [Math.max(40,Math.min(w-40,Math.round(x))),Math.max(40,Math.min(h-40,Math.round(y)))]
  }
  function place(next:Point) {
    point=next
    graph.reveal(next)
    preview()
    hint(graph.free(next,source)?'Preview only · Tap empty space or use the arrows to position. Enter places it.':'Too close to another room. Choose an open spot.')
  }
  const steps:Record<string,Point>={ArrowLeft:[-8,0],ArrowRight:[8,0],ArrowUp:[0,-8],ArrowDown:[0,8]}
  function nudge(key:string) {
    if (!point) return
    const [x,y]=steps[key]!
    place(bound([point[0]+x,point[1]+y],source,false))
  }
  function form() {
    actions.begin()
    const room=tool==='room', move=tool==='move'
    const key=tool==='cost'?state.selection:label(source+':'+target)
    const heading=room?'New room':move?'Move '+source:tool==='connect'?'Connect '+key:'Passage '+label(key)
    dock.hidden=false
    dock.innerHTML='<form id="proposal" class="tools"><h3>'+heading+'</h3>'+
      (move?'':'<label>'+(room?'Room ID':'Cost')+'<input id="draft" aria-describedby="tip" autocomplete="off" spellcheck="false" '+
        (room?'':'inputmode="numeric"')+'></label>')+
      '<button class="primary" id="apply">'+(move?'Place here':'Apply')+'</button>'+
      (move || !state.valid?'':'<button id="runEdit">Apply &amp; Check</button>')+
      '<button type="button" id="cancelEdit">Cancel</button></form>'
    if (point) {
      for (const [name,symbol] of Object.entries({ArrowLeft:'←',ArrowUp:'↑',ArrowDown:'↓',ArrowRight:'→'})) {
        const b=document.createElement('button')
        b.type='button'
        b.setAttribute('aria-label','Nudge '+name.slice(5).toLowerCase())
        b.textContent=symbol
        b.onclick=()=>nudge(name)
        el('proposal').append(b)
      }
    }
    button('cancelEdit').onclick=cancel
    if (!move) {
      input().value=room?'':String(state.draft.passages.find(p=>keyOf(p)===key)?.cost??1)
      let previous=input().value
      input().oninput=()=>{
        actions.begin()
        if (input().value.length>limits.line) {
          input().value=previous
          hint('Edit exceeds the input limit.')
          return
        }
        previous=input().value
        input().removeAttribute('aria-invalid')
        tip.classList.remove('error')
        tip.setAttribute('role','status')
      }
    }
    const revision=state.documentRevision
    el('proposal').onsubmit=e=>{
      e.preventDefault()
      if (!pending() || state.documentRevision!==revision) return
      if (point && !graph.free(point,source)) { hint('Rooms overlap. Move the preview to an open spot.');return }
      if (move && point) {
        const moved=graph.position(source,point)
        clear()
        if (moved) actions.layoutChanged()
        else actions.render()
        focusGraph()
        hint(moved?'Room moved. Choose With layout to save positions.':'Room position unchanged.')
        return
      }
      try {
        const value=input().value
        const [a,b]=tool==='cost'?key.split(':'):[source,target]
        const doc=room?edit.rename(state.draft,value):edit.passage(state.draft,a!,b!,value,tool==='cost'?key:undefined)
        const run=(e as SubmitEvent).submitter?.id==='runEdit'
        actions.commit(doc,room?value:pairKey(a!,b!),run,'',room?point:undefined)
        focusGraph()
      } catch(error) {
        tip.setAttribute('role','alert')
        hint(actions.diagnostic(error))
        tip.classList.add('error')
        input().setAttribute('aria-invalid','true')
        input().focus()
      }
    }
    actions.render()
    if (point) place(point)
    else hint('Preview only · Enter a whole number from 1 to 999,999,999. Escape cancels.')
    if (move) focusGraph()
    else input().select()
  }
  function start(next:Tool,id='') {
    if (pending()) return
    clear()
    editing=true
    tool=next
    source=id
    if (graph.pan) graph.togglePan()
    if (next==='room') {
      point=graph.suggest()
      if (point[1]>graph.geometry.h) hint('The layout will expand to fit this room.')
      form()
    } else if (next==='move' && id) {
      point=points().get(id)
      form()
    } else if (next==='cost') form()
    else { actions.render(); focusGraph() }
  }
  function cost() {
    if (state.selection.includes(':')) start('cost')
  }
  function connect(a:string,b:string) {
    source=a
    tool='connect'
    target=''
    if (!b || a===b || state.draft.passages.some(p=>keyOf(p)===pairKey(a,b))) {
      actions.render()
      hint(!b?'Drop on another room, or select it now.':a===b?'A room cannot connect to itself. Choose another room.':'That two-way passage already exists. Choose another room.')
      return
    }
    target=b
    form()
  }
  function pick(key:string) {
    if (pending()) {
      hint('Finish the preview or cancel it first.')
      return
    }
    if (!tool) { state.select(key); return }
    if (!points().has(key)) { hint('Choose a room.');return }
    if (tool==='connect' && source) connect(source,key)
    else start(tool,key)
  }
  graph.pick=pick
  graph.refresh=overlays
  button('first').onclick=button('addRoom').onclick=()=>start('room')
  button('addPass').onclick=()=>start('connect')
  button('move').onclick=()=>start('move',points().has(state.selection)?state.selection:'')
  view.addEventListener('keydown',e=>{
    if (!point) return
    if (Object.hasOwn(steps,e.key)) nudge(e.key)
    else if (e.key==='Enter') button('apply').click()
    else return
    e.preventDefault()
    e.stopImmediatePropagation()
  },true)

  function local(e:PointerEvent):Point {
    const p=new DOMPoint(e.clientX,e.clientY).matrixTransform(svg.getScreenCTM()!.inverse())
    return [p.x,p.y]
  }
  function near([x,y]:Point) {
    for (const [id,[u,v]] of points()) if (Math.hypot(x-u,y-v)<=34) return id
    return ''
  }
  function interrupt() {
    if (!drag) return
    const {pointer}=drag
    drag=undefined
    if (svg.hasPointerCapture(pointer)) svg.releasePointerCapture(pointer)
    preview()
    hint('Gesture cancelled. No changes applied.')
  }
  view.addEventListener('pointerdown',e=>{
    suppress=false
    if (drag) {interrupt();suppress=true;return}
    if (e.button || !e.isPrimary || graph.pan || !editing || !(e.target instanceof Element) || !svg.contains(e.target)) return
    const handle=e.target.closest('[data-handle]')?.getAttribute('data-handle')
    const key=handle || valueOf(e.target) || ''
    if (!tool && !points().has(key)) return
    e.stopPropagation()
    if (pending() && !point) return
    actions.begin()
    suppress=true
    drag={pointer:e.pointerId,start:local(e),room:key,link:!!handle,moved:false}
    svg.setPointerCapture(e.pointerId)
  },true)
  view.addEventListener('click',e=>{
    if (suppress && e.detail && svg.contains(e.target as Node)) {e.stopPropagation();suppress=false}
  },true)
  function destination(d:Drag,p:Point):Point {
    const original=points().get(d.room)!
    return bound([original[0]+p[0]-d.start[0],original[1]+p[1]-d.start[1]],d.room)
  }
  // Chrome can start scrolling over SVG children despite touch-action on a group.
  // Claim only single-finger edits on rooms and handles. Keep blank-space swipes native.
  svg.addEventListener('touchmove',e=>{
    if (drag && points().has(drag.room) && e.touches.length===1 && e.cancelable) e.preventDefault()
  },{passive:false})
  svg.addEventListener('pointermove',e=>{
    if (!drag || drag.pointer!==e.pointerId) return
    const p=local(e)
    if (Math.hypot(p[0]-drag.start[0],p[1]-drag.start[1])*(svg.getScreenCTM()?.a??1)>4) drag.moved=true
    if (!drag.moved) return
    if (point) preview(bound(p,source),source)
    else if (drag.link || tool==='connect') preview(p,'',source||drag.room)
    else if (!tool && points().has(drag.room)) preview(destination(drag,p),drag.room)
  })
  svg.addEventListener('pointerup',e=>{
    if (!drag || drag.pointer!==e.pointerId) return
    const d=drag
    const box=view.getBoundingClientRect()
    if (e.clientX<box.left || e.clientX>box.right || e.clientY<box.top || e.clientY>box.bottom) {interrupt();return}
    drag=undefined
    const p=local(e)
    preview()
    if (point) {
      place(bound(p,source))
      if (tool==='room') input().focus({preventScroll:true})
      return
    }
    if (d.link || (tool==='connect' && d.moved)) {
      const first=source || d.room
      if (!points().has(first)) return
      if (d.moved) connect(first,near(p))
      else start('connect',first)
    } else if (tool || !d.moved) {
      if (d.room) pick(d.room)
    } else if (points().has(d.room)) {
      const next=destination(d,p)
      if (!graph.free(next,d.room)) {hint('Too close to another room. Original position kept.');return}
      if (!graph.position(d.room,next)) return
      actions.layoutChanged()
      hint('Moved '+d.room+'. Choose With layout to save positions.')
    }
  })
  for (const name of ['pointercancel','lostpointercapture'] as const) svg.addEventListener(name,e=>{
    if (drag?.pointer===e.pointerId) interrupt()
  })
  window.addEventListener('blur',interrupt)
  window.addEventListener('pagehide',interrupt)
  document.addEventListener('visibilitychange',()=>{if (document.hidden) interrupt()})
  return {
    pick,cost,sync,clear,get pending(){return pending()},
    get previewing(){return !!tool},
    reset(edit:boolean,example:boolean) {
      clear()
      editing=edit
      sampleRevision=example?state.revision+1:-1
      guide(0)
    },
    escape() {
      if (drag) interrupt()
      else if (!el('extras').hidden) {closeMenu();button('moreTools').focus()}
      else if (step) endGuide()
      else if (tool) cancel()
      else return false
      return true
    }
  }
}
