import { comparePassages } from '../src/domain.ts'
import type { Row } from '../src/resilience.ts'
import type { Found } from '../src/search.ts'
import type { Workspace } from './state.ts'
import { keyOf, kinds } from './protocol.ts'
import { button, choice, el, fmt, icon, incident, label, showInside } from './ui.ts'

const names = ['Disconnected','Longer route','Equal-cost reroute','Route intact']
const outcomes = ['Objective disconnected','Longer alternative','Equal-cost reroute','Original route intact']
const symbols = ['×','↗','=','✓']
const number = (r:Row) => kinds.indexOf(r.outcome)
const delta = (n:number) => (n>0?'+':'')+fmt(n)
function outcome(r:Row, long=false) {
  const i = number(r)
  return '<span class="outcome o'+i+'"><span aria-hidden="true">'+symbols[i]+'</span>'+(long?outcomes:names)[i]+'</span>'
}
export function status(s: Workspace) {
  if (s.summary?.status === 'no-baseline') return 'Objective already unreachable. Reachable from '+
    s.draft.entry+': '+s.summary.reachable.join(', ')+'.'
  return s.message || (s.complete ? s.complete.rows.length+' passages checked.' : '')
}
export function comparison(s:Workspace, records:boolean) {
  const { draft, selection, row, detail, complete } = s
  const paths: Found[] = []
  function trip(name:string,route:Found) {
    paths.push(route)
    return '<div class="trip"><span>'+name+'</span><strong class="path" translate="no"></strong><b>'+
      fmt(route.cost)+'</b></div>'
  }
  const edge = draft.passages.find(p=>keyOf(p)===selection)
  let html = ''
  if (edge) {
    html = '<div class="bar"><div class="caption"><h2>'+(row?'Closing ':'Passage ')+label(selection)+
      '</h2><span>Passage cost '+fmt(edge.cost)+'</span></div>'+
      (records?'':'<button id="quickEdit">'+icon('edit')+'Edit cost</button>')+'</div>'
  } else if (selection) {
    const connected = draft.passages.map(keyOf).filter(k=>incident(k,selection))
    html = '<div class="bar"><h2>Room '+selection+'</h2><span>'+connected.length+' connected passages</span></div>'+
      '<div class="connected">'+connected.map(k=>'<button data-value="'+k+'">'+label(k)+'</button>').join('')+'</div>'
  } else html = '<h2>'+(complete?'Original route':'Route comparison')+'</h2>'
  if (row && complete) {
    const reason = {
      disconnected:'Every route from '+draft.entry+' to '+draft.objective+' needs this passage.',
      longer:'The least costly bypass increases the journey cost.',
      equal:'The path changes, but its total cost stays the same.',
      intact:'The original route does not use this passage.'
    }
    html += '<div class="result">'+outcome(row,true)+'<strong class="o'+number(row)+'">'+
      (row.outcome === 'disconnected'?'No route':delta(row.delta)+(row.delta===1?' unit':' units'))+'</strong></div>'+
      trip('Original',complete.baseline)
    if (detail) {
      html += (detail.status==='found'?trip('After closure',detail):
        '<div class="trip"><span>Reachable from '+draft.entry+'</span><strong>'+detail.reachable.join(', ')+'</strong></div>')+
        '<p>'+reason[row.outcome]+'</p>'
    } else html += '<p>'+s.message+'</p>'+(s.retry?'<button id="retry">Retry comparison</button>':'')
  } else html += complete?trip('Original',complete.baseline)+'<p>Select a passage to compare routes.</p>':
    '<p class="'+(s.retry?'error':'')+'">'+status(s)+'</p>'
  // Preserve the styled separators of unchanged paths. Only consult the current panel.
  const panel = el('comparison')
  const previous = panel.querySelectorAll('.path')
  panel.innerHTML = html
  panel.querySelectorAll('.path').forEach((slot,i)=>{
    const route = paths[i]!
    const existing = previous[i]
    if (existing && existing.textContent===route.path.join(' → ')) slot.replaceWith(existing)
    else slot.innerHTML = route.path.join(' <i>→</i> ')
  })
  if (s.retry === 'detail') button('retry').onclick = () => s.inspect()
}

export const pageSize = 64
export function pager(prefix:string, index:number, count:number) {
  if (count <= pageSize) return ''
  return '<div class="pages"><button id="'+prefix+'Prev" '+(index?'':'disabled')+'>Previous</button>'+
    '<span>'+(1+index*pageSize)+'–'+Math.min(count,(index+1)*pageSize)+' of '+count+
    '</span><button id="'+prefix+'Next" '+((index+1)*pageSize>=count?'disabled':'')+'>Next</button></div>'
}

export class Table {
  private sort = 'impact'
  private sign = 1
  private page = 0
  private state: Workspace
  private previous = ''
  private intent = -1
  private source: Workspace['summary']
  private visibleRows: Row[] = []
  constructor(state: Workspace) {
    this.state = state
    choice('filter').onchange = () => { this.page = 0; this.draw() }
    button('rank').onclick = () => { this.sort = 'impact'; this.page = 0; this.draw() }
    for (const b of document.querySelectorAll<HTMLButtonElement>('[data-sort]')) b.onclick = () => {
      const column = b.dataset.sort!
      this.sign = this.sort === column ? -this.sign : 1
      this.sort = column
      this.page = 0
      this.draw()
    }
  }

  private order(a:Row,b:Row) {
    const keys = comparePassages(a.passage,b.passage)
    if (this.sort==='key') return this.sign*keys
    if (this.sort==='kind') return this.sign*(number(a)-number(b)) || keys
    if (a.outcome==='disconnected' || b.outcome==='disconnected') {
      return Number(a.outcome==='disconnected')-Number(b.outcome==='disconnected') || keys
    }
    return this.sign*(this.sort==='cost'?a.cost-b.cost:a.delta-b.delta) || keys
  }

  draw() {
    const s = this.state
    const {complete, selection, draft} = s
    const filter = choice('filter')
    const changed = this.intent!==s.selectionIntent || selection!==this.previous || this.source!==s.summary
    this.intent = s.selectionIntent
    if (this.source !== s.summary) {
      this.page = 0
      filter.value = 'all'
      this.sort = 'impact'
    }
    this.source = s.summary
    this.previous = selection
    if (changed && s.row && filter.value!==String(number(s.row))) filter.value='all'
    const rows = complete?.rows ?? []
    const visible = rows.filter(r=>filter.value==='all' || number(r)===Number(filter.value))
    if (this.sort!=='impact') visible.sort((a,b)=>this.order(a,b))
    if (changed && s.row) this.page = Math.max(0,Math.floor(visible.indexOf(s.row)/pageSize))
    filter.disabled = button('rank').disabled = !complete
    button('rank').setAttribute('aria-pressed',String(this.sort==='impact'))
    for (const b of document.querySelectorAll<HTMLButtonElement>('[data-sort]')) {
      const active = this.sort===b.dataset.sort
      b.querySelector('svg')?.remove()
      b.insertAdjacentHTML('beforeend',icon(active?(this.sign===1?'up':'desc'):'sortBoth'))
      b.parentElement!.setAttribute('aria-sort',active?(this.sign===1?'ascending':'descending'):'none')
    }
    el('total').textContent = complete?(visible.length===rows.length?rows.length+' checked':visible.length+' of '+rows.length):''
    const table = el('rows').closest('table')!
    table.hidden = !visible.length
    table.classList.toggle('longCosts',visible.some(r=>keyOf(r.passage).length>9 || (r.outcome!=='disconnected' && r.cost>=100000)))
    const page = visible.slice(this.page*pageSize,(this.page+1)*pageSize)
    if (page.length===this.visibleRows.length && page.every((r,i)=>r===this.visibleRows[i])) {
      for (const tr of el('rows').querySelectorAll('tr')) {
        const control = tr.querySelector('button')!
        const k = control.dataset.value!
        const cls = k===selection?'current':incident(k,selection)?'related':''
        if (tr.className===cls) continue
        tr.className = cls
        control.setAttribute('aria-pressed',String(k===selection))
      }
    } else {
      this.visibleRows = page
      el('rows').innerHTML = page.map(r=>{
        const k = keyOf(r.passage)
        const absent = r.outcome==='disconnected'
        return '<tr class="'+(k===selection?'current':incident(k,selection)?'related':'')+'"><th scope="row">'+
          '<button data-value="'+k+'" aria-label="Inspect closure '+label(k)+'" aria-pressed="'+(k===selection)+'">'+label(k)+
          '</button></th><td>'+outcome(r)+'</td><td><span class="numLabel">Cost </span>'+(absent?'—':fmt(r.cost))+
          '</td><td><span class="numLabel">Change </span>'+(absent?'—':delta(r.delta))+'</td></tr>'
      }).join('')
    }
    el('noResults').hidden = !!visible.length
    el('noResults').textContent = complete?'No matching closures. Choose All outcomes.':status(s)
    const critical = rows.filter(r=>r.outcome==='disconnected')
    const note = !complete?'Distances use passage costs, not drawing scale.':
      selection && !selection.includes(':')?'Highlighted rows connect to '+selection+'.':
      critical.length===1?'Only '+label(keyOf(critical[0]!.passage))+' disconnects '+draft.objective+' from '+draft.entry+'.':
      critical.length?critical.length+' passages disconnect this pair.':'Every single closure leaves a route.'
    el('foot').innerHTML = pager('result',this.page,visible.length)+note
    for (const side of ['Prev','Next']) {
      const id = 'result'+side
      if (button(id)) button(id).onclick = () => {
        this.page += side==='Next'?1:-1
        this.draw()
        el('scroll').scrollTop=0
        el('scroll').focus()
      }
    }
    if (changed) showInside(el('scroll'),'tr.current',44)
  }
}
