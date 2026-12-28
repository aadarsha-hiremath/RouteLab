import { InputError, limits, pairKey } from '../src/domain.ts'
import type { Project } from '../src/domain.ts'
import * as edit from './editor.ts'
import { Files } from './files.ts'
import { Jobs } from './jobs.ts'
import { Workspace } from './state.ts'
import { keyOf } from './protocol.ts'
import { createStudio } from './studio.ts'
import { Diagram } from './diagram.ts'
import type { Layout, Point } from './document.ts'
import { comparison, pageSize, pager, status, Table } from './results.ts'
import { button, choice, el, fmt, icon, incident, label, say, showInside, valueOf } from './ui.ts'

for (const item of document.querySelectorAll<HTMLElement>('[data-icon]')) {
  item.insertAdjacentHTML('afterbegin',icon(item.dataset.icon!))
}
const jobs = new Jobs(()=>new Worker(new URL('./worker.js',import.meta.url),{type:'module'}))
const files = new Files()
const state = new Workspace(jobs,render)
const graph = new Diagram(state)
const table = new Table(state)
const dialog = el<HTMLDialogElement>('dialog')
const file = el<HTMLInputElement>('file')
let records = false, expanded = false, recordPage = 0, selectionIntent = -1, revision = -1
let documentRevision = -1
const studio = createStudio(state,graph,{render,commit,diagnostic,remove,editor,setPair,begin:cancelRead,layoutChanged:()=>{cancelRead();state.layoutChanged()}})
let modalDirty = false
let warned = false
const mode = choice('mode')
const preference = 'routelab.cb.analysis'
try { state.setAutomatic(localStorage.getItem(preference)==='auto') } catch { /* Manual default */ }
mode.value = state.automatic?'auto':'manual'
mode.onchange = () => {
  state.setAutomatic(mode.value==='auto')
  try { localStorage.setItem(preference,state.automatic?'auto':'manual') }
  catch { notice('Preference storage unavailable. This choice lasts until you reload.') }
}

// Interactions can defer an existing intent, but never create one.
const pointers = new Set<number>()
const viewKeys = new Set<string>()
function pauseWhileEditing() {
  state.pause(!!pointers.size || !!viewKeys.size || studio.previewing || dialog.open)
}
el('graph').addEventListener('pointerdown',e=>{
  pointers.add(e.pointerId)
  pauseWhileEditing()
},true)
for (const event of ['pointerup','pointercancel','lostpointercapture'] as const) {
  window.addEventListener(event,e=>{ if (pointers.delete(e.pointerId)) pauseWhileEditing() })
}
el('graph').addEventListener('keydown',e=>{
  if (e.key.startsWith('Arrow') || ['+','=','-','0','Enter',' '].includes(e.key)) {
    viewKeys.add(e.code)
    pauseWhileEditing()
  }
},true)
window.addEventListener('keyup',e=>{ if (viewKeys.delete(e.code)) pauseWhileEditing() })
function endInteraction() {
  pointers.clear()
  viewKeys.clear()
  pauseWhileEditing()
}
window.addEventListener('blur',endInteraction)
dialog.addEventListener('close',pauseWhileEditing)

function cancelRead() {
  files.abort()
  notice()
}
function warning(e:BeforeUnloadEvent) {
  e.preventDefault()
  e.returnValue = true
}
function unsaved() {
  return state.dirty || studio.pending || modalDirty
}
function protect() {
  const needed = unsaved()
  if (needed === warned) return
  warned = needed
  if (needed) window.addEventListener('beforeunload',warning)
  else window.removeEventListener('beforeunload',warning)
}
function discard() {
  return !unsaved() || confirm('Discard unsaved changes and replace this level?')
}
function notice(message='',error=false) {
  const box = el('notice')
  box.textContent = message
  box.hidden = !message
  box.classList.toggle('error',error)
  if (message) {
    const dismiss = document.createElement('button')
    dismiss.textContent = files.loading?'Cancel open':'Dismiss'
    dismiss.onclick = () => { files.abort(); notice(); button('open').focus() }
    box.append(dismiss)
  }
}
function diagnostic(error:unknown) {
  if (!(error instanceof InputError)) return 'File operation failed. Try again.'
  if (error.field==='workspace') return error.category==='version'?'Unsupported workspace version. Open a version 1 workspace.':'Invalid workspace format. Check the file and try again.'
  if (error.field==='layout') return 'Cannot export these positions. Check the layout or choose Graph only.'
  const hint = { cost:'Use 1–999,999,999 without leading zeros.',identifier:'Use 1–32 letters or digits, with hyphens or underscores after the first character.',
    reference:'Add the missing room or change its reference.',loop:'Choose different rooms.',
    endpoints:'Entry and objective must differ.',version:'Only RouteLab 1 is supported.',
    duplicate:'Use a unique room or passage.',format:'Check spelling and separators.',size:'Check the project limits.',
    missing:'Supply the missing field.',encoding:'Use plain ASCII records without a BOM.',exclusion:'Select an existing passage.' }
  return error.message+' — '+hint[error.category]
}
function controls() {
  for (const name of ['entry','objective']) choice(name).disabled = studio.pending
  const blocked = !state.valid || studio.pending
  button('export').disabled = blocked || files.downloading
  const check = button('check')
  check.disabled = blocked && !state.active && !state.waiting
  check.innerHTML = state.waiting?icon('close')+'Cancel pending':
    state.active?icon('close')+'Cancel '+(state.active.op==='summary'?'analysis':'detail'):
    icon('play')+(state.retry==='summary'?'Retry analysis':'Check passages')
}
function commit(doc:Project,key='',check=false,oldRoom='',point?:Point) {
  cancelRead()
  studio.clear()
  state.commit(doc,key,true,check,()=>{
    if (point) graph.position(key,point)
    graph.preserve(doc,oldRoom,key)
  })
}
function replace(doc:Project,example=false,layout?:Layout) {
  cancelRead()
  studio.reset(doc===edit.empty,example)
  records = expanded = false
  state.commit(doc,example?'C:D':'',false,example,()=>graph.resetLayout(layout,doc))
}
function abandon() {
  if (studio.pending && !confirm('Discard the pending edit?')) return false
  studio.clear()
  return true
}
function remove(key:string) {
  if (!key || studio.pending) return
  cancelRead()
  const d = state.draft
  const room = d.rooms.includes(key)
  const count = d.passages.filter(p=>incident(keyOf(p),key)).length
  const lost = key===d.entry?'entry':key===d.objective?'objective':''
  el('modalTitle').textContent = 'Delete '+(room?'room ':'passage ')+label(key)+'?'
  el('content').innerHTML = '<p>'+(room?'This also removes '+count+' connected passage'+(count===1?'':'s')+'. ':'Both rooms will remain. ')+
    (lost?'You will need a new '+lost+'. ':'')+'This cannot be undone.</p>'+
    '<div class="modalActions"><button id="keep" autofocus>Cancel</button><button id="delete">Delete</button></div>'
  dialog.onclose = () => el('content').replaceChildren()
  button('keep').onclick = () => dialog.close()
  button('delete').onclick = () => {
    dialog.close()
    const next = edit.remove(d,key)
    commit(next,next.rooms[0])
    if (next.rooms.length) el('viewport').focus()
    else button('first').focus()
  }
  dialog.showModal()
  pauseWhileEditing()
  button('keep').focus()
}
function setPair(role:'entry'|'objective', id:string) {
  try {
    const doc = edit.endpoint(state.draft,role,id)
    if (abandon()) commit(doc,state.selection)
  } catch (error) { notice(diagnostic(error),true) }
  choice(role).value = state.draft[role]
  choice(role).focus()
}
function startCost() { studio.cost() }
function context() {
  const {draft,selection:key} = state
  const box = el('context')
  box.replaceChildren()
  if (!key) return
  const edge = draft.passages.find(p=>keyOf(p)===key)
  const connected = draft.passages.filter(p=>incident(keyOf(p),key))
  box.innerHTML = (edge?'<h3>Passage '+label(key)+'</h3><p>Two-way cost '+fmt(edge.cost)+'</p>'+
    '<button id="edit">'+icon('edit')+'Edit cost</button>':
    '<h3>Room '+key+'</h3><p>'+connected.length+' connected passages</p>'+
    '<div class="pairActions"><button id="asEntry">Set entry</button><button id="asGoal">Set objective</button></div>')+
    '<div class="pairActions"><button id="modify">'+(edge?'Edit passage':'Rename')+'</button><button id="remove">Delete</button></div>'
  box.inert = studio.pending
  if (edge) button('edit').onclick = startCost
  else {
    button('asEntry').onclick = () => setPair('entry',key)
    button('asGoal').onclick = () => setPair('objective',key)
  }
  button('modify').onclick = () => editor(edge?'passage':'room',key)
  button('remove').onclick = () => remove(key)
}
function sidebar(changed:boolean) {
  const {draft,selection:key} = state
  const count = draft.rooms.length + draft.passages.length
  if (changed && key) {
    const index = key.includes(':')?draft.rooms.length+draft.passages.findIndex(p=>keyOf(p)===key):draft.rooms.indexOf(key)
    recordPage = Math.max(0,Math.floor(index/pageSize))
  }
  const start = pageSize*recordPage
  const rooms = draft.rooms.slice(start,start+pageSize)
  const edges = draft.passages.slice(Math.max(0,start-draft.rooms.length),Math.max(0,start+pageSize-draft.rooms.length))
  const item = (value:string,text:string) => '<button data-value="'+value+'" aria-pressed="'+(key===value)+'">'+text+'</button>'
  el('recordList').innerHTML = pager('record',recordPage,count)+
    (rooms.length?'<h3>Rooms</h3><div class="rooms '+(rooms.some(id=>id.length>3)?'long':'')+'">'+
      rooms.map(id=>item(id,id)).join('')+'</div>':'')+
    (edges.length?'<div class="bar"><h3>Passages</h3><span>Cost</span></div><div class="links">'+
      edges.map(p=>item(keyOf(p),icon('passage')+'<span>'+label(keyOf(p))+'</span><strong>'+fmt(p.cost)+'</strong>')).join('')+'</div>':'')+
    (!count?'<p>Add a room to get started.</p>':'')
  for (const side of ['Prev','Next']) {
    const id = 'record'+side
    if (button(id)) button(id).onclick = () => {
      recordPage += side==='Next'?1:-1
      sidebar(false)
      el('recordList').scrollTop = 0
      el('recordList').focus()
    }
  }
  context()
  if (changed) showInside(el('recordList'),'[aria-pressed=true]')
}

function render() {
  const focused = document.activeElement
  const region = focused?.closest('#drawing,#rows,#recordList,#comparison,#context,#selection')
  const selected = valueOf(focused)
  const {draft,selection} = state
  const changed = revision!==state.revision || selectionIntent!==state.selectionIntent
  if (documentRevision!==state.documentRevision) {
    el('title').textContent = draft.title ?? 'Untitled level'
    el('title').setAttribute('aria-label','Edit title, '+el('title').textContent)
    el('edited').hidden = !state.dirty
    documentRevision = state.documentRevision
  }
  if (revision!==state.revision) {
    recordPage = 0
    for (const role of ['entry','objective'] as const) {
      const select = choice(role)
      if (select.options.length!==draft.rooms.length+1 || draft.rooms.some((id,i)=>select.options[i+1]?.value!==id)) {
        select.replaceChildren(new Option('—',''),...draft.rooms.map(id=>new Option(id,id)))
      }
      select.value = draft[role]
      select.title = draft[role]
    }
    button('addPass').disabled = draft.rooms.length < 2
    button('addRoom').disabled = draft.rooms.length >= limits.rooms
    revision = state.revision
  }
  selectionIntent = state.selectionIntent
  pauseWhileEditing()
  protect()
  controls()
  el('workspace').classList.toggle('expanded',expanded)
  el('workspace').classList.toggle('withRecords',records&&!expanded)
  el('records').hidden = !records || expanded
  for (const id of ['toolbar','analysis','comparison']) el(id).hidden = expanded
  button('toggle').setAttribute('aria-expanded',String(records))
  button('expand').setAttribute('aria-pressed',String(expanded))
  button('expand').innerHTML = expanded?icon('restore')+'Restore':icon('expand')+'Expand'
  if (records && !expanded) sidebar(changed)
  else if (el('recordList').childElementCount || el('context').childElementCount) {
    // Retain only the pending token, never controls that capture an older document.
    el('recordList').replaceChildren()
    el('context').replaceChildren()
  }
  graph.draw()
  table.draw()
  comparison(state,records)
  studio.sync()
  if (changed) el('comparison').scrollTop = 0
  if (button('quickEdit')) button('quickEdit').disabled = studio.pending
  if (button('quickEdit')) button('quickEdit').onclick = startCost
  if (region && focused && !focused.isConnected) {
    const next = selected?region.querySelector<HTMLElement>('[data-value="'+selected+'"][role=button],button[data-value="'+selected+'"]'):
      focused.id?el(focused.id):null
    if (next) next.focus({preventScroll:true})
    else if (!dialog.open) el(region.id==='drawing'?'viewport':'comparison').focus({preventScroll:true})
  }
  say((selection?label(selection)+'. ':'')+(state.detail && state.row?state.row.outcome+'. ':'')+status(state))
}

function toggle(open:boolean) {
  records = open
  render()
  if (open) {
    sidebar(true)
    button('hideRecords').focus()
  } else button('toggle').focus()
}
function expand() {
  expanded = !expanded
  if (graph.pan) graph.togglePan()
  render()
  button('expand').focus()
  el('graph').scrollIntoView({block:'nearest'})
}

function editor(kind:'room'|'passage'|'paste'|'title', old='') {
  const opener = document.activeElement?.id
  if (!abandon()) return
  files.abort()
  notice()
  render()
  const d = state.draft
  const edge = d.passages.find(p=>keyOf(p)===old)
  const caption = kind==='paste'?'Paste records':kind==='title'?'Project title':(old?'Edit ':'Add ')+kind
  el('modalTitle').textContent = caption
  const field = (name:string,id:string,tag='<input autocomplete="off" spellcheck="false"') =>
    '<label>'+name+tag+' id="'+id+'"></label>'
  const options = d.rooms.map(id=>'<option>'+id+'</option>').join('')
  const select = (id:string) => '<label>'+id+'<select id="'+id+'">'+options+'</select></label>'
  const content = kind==='passage'?select('From')+select('To')+field('Two-way cost','token','<input inputmode="numeric"'):
    kind==='paste'?'<p>One record per line. Use room A or passage A B 2. Line numbers refer to the combined draft.</p>'+
      '<label>Records<textarea rows="8" id="token" spellcheck="false"></textarea></label>':
      field(kind==='room'?'Room ID':'Title (optional)','token')
  el('content').innerHTML = '<form id="form">'+content+'<p role="alert" id="problem"></p><div class="modalActions">'+
    '<button type="button" id="dismiss">Cancel</button><button class="primary">Apply</button>'+(state.valid?'<button id="both">Apply &amp; Check</button>':'')+'</div></form>'
  const token = el<HTMLInputElement>('token')
  for (const field of el('form').querySelectorAll<HTMLInputElement>('input,select,textarea')) {
    field.name = field.id
    field.autocomplete = 'off'
  }
  token.value = kind==='title'?d.title??'':kind==='passage'?String(edge?.cost??1):old
  if (kind==='passage') {
    choice('From').value = edge?.from ?? (d.rooms.includes(state.selection)?state.selection:d.rooms[0]!)
    choice('To').value = edge?.to ?? d.rooms.find(x=>x!==choice('From').value)!
  }
  let previous = token.value
  token.oninput = () => {
    if (token.value.length > (kind==='paste'?limits.bytes:limits.line)) {
      token.value = previous
      el('problem').textContent = 'Edit exceeds the input limit.'
    } else previous = token.value
  }
  el('form').oninput = () => { modalDirty = true; protect() }
  button('dismiss').onclick = ()=>dialog.close()
  el('form').onsubmit = e => {
    e.preventDefault()
    try {
      const value = token.value
      const a = choice('From')?.value, b = choice('To')?.value
      const doc = kind==='room'?edit.rename(d,value,old):kind==='paste'?edit.paste(d,value):
        kind==='title'?edit.title(d,value):edit.passage(d,a,b,value,old)
      dialog.close()
      commit(doc,kind==='room'?value:kind==='passage'?pairKey(a,b):state.selection,(e as SubmitEvent).submitter?.id==='both',kind==='room'?old:'')
      if (!document.activeElement || document.activeElement===document.body) button('toggle').focus()
    } catch (error) {
      el('problem').textContent = diagnostic(error)
      token.focus()
    }
  }
  dialog.showModal()
  pauseWhileEditing()
  dialog.onclose = () => {
    modalDirty = false
    protect()
    el('content').replaceChildren()
    if (opener && document.activeElement===document.body) (button(opener) ?? button('toggle')).focus()
  }
  token.select()
}

button('close').onclick = () => dialog.close()
button('title').onclick = () => editor('title')
button('manual').onclick = () => editor('passage')
button('paste').onclick = () => editor('paste')
button('toggle').onclick = () => toggle(!records)
button('hideRecords').onclick = () => toggle(false)
button('expand').onclick = expand
for (const role of ['entry','objective'] as const) choice(role).onchange = () => setPair(role,choice(role).value)
for (const id of ['recordList','rows','comparison']) el(id).onclick = e => {
  const key = valueOf(e.target) || (e.target instanceof Element ? e.target.closest('tr')?.querySelector('button')?.dataset.value : '')
  if (key) {
    studio.pick(key)
    if (!studio.pending) graph.centerIfZoomed(key)
  }
}
button('check').onclick = () => state.active || state.waiting ? state.cancel() : state.run()
button('new').onclick = () => { files.abort(); notice(); if (discard()) { replace(edit.empty); button('addRoom').focus() } }
button('sample').onclick = () => { files.abort(); notice(); if (discard()) { replace(edit.sample,true); button('check').focus() } }
button('open').onclick = () => { files.abort(); notice(); file.value=''; file.click() }
file.onchange = () => {
  const selected = file.files?.[0]
  file.value = ''
  if (!selected) return
  files.read(selected,()=>state.documentRevision,discard,opened=>{
    replace(opened.doc,false,opened.layout)
    if (opened.fallback) notice('The saved positions were missing or invalid. Opened with the default layout.')
    button('check').focus()
  },
    error=>{ if (error==='declined') notice(); else notice(diagnostic(error),true) })
  if (files.loading) notice('Opening level…')
}
function download(withLayout:boolean) {
  if (!state.valid || studio.pending) return
  try {
    files.download(state.valid,controls,withLayout?graph.geometry:undefined)
    notice(withLayout?'Download requested. Reopen level-with-layout.routelabx to verify the saved positions.':
      'Download requested. The .routelab file saves the graph only. It opens with the default layout.')
    controls()
  } catch(error) { notice(diagnostic(error),true) }
}
button('export').onclick = () => {
  if (!graph.custom) return download(false)
  cancelRead()
  el('modalTitle').textContent = 'Export level'
  el('content').innerHTML = '<p><strong>With layout</strong> keeps your room positions and opens at Fit. Zoom and pan are temporary. Choose level-with-layout.routelabx to reopen it.</p>'+
    '<p><strong>Graph only</strong> saves level.routelab without custom positions. It opens with the default layout in this and earlier versions.</p>'+
    '<div class="modalActions"><button id="plain">Graph only</button><button id="withLayout" class="primary">With layout</button></div>'
  for (const id of ['plain','withLayout']) button(id).onclick = () => {
    dialog.close()
    download(id==='withLayout')
  }
  dialog.onclose = () => el('content').replaceChildren()
  dialog.showModal()
  pauseWhileEditing()
  button('withLayout').focus()
}
document.addEventListener('keydown',e=>{
  if (e.key!=='Escape' || dialog.open) return
  if (studio.escape()) { e.preventDefault(); return }
  if (graph.pan) graph.togglePan()
  else if (expanded) expand()
  else if (records) toggle(false)
})
window.addEventListener('pagehide',()=>{ files.abort(); files.release(); state.cancel(); endInteraction() })
window.addEventListener('pageshow',()=>{ controls(); if (!files.loading) notice() })
replace(edit.empty)
