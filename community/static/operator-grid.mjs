import {schedule,contact,clusters} from './operator-values.mjs'

const esc=x=>String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))
const cellText=v=>typeof v==='object'&&v!==null?JSON.stringify(v,null,2):String(v??'')
const valueText=v=>Array.isArray(v)?v.map(cellText).join(' · '):cellText(v)
const tag=([k,v])=>`<span class="valueTag ${k==='Testo fonte'?'unread':''}"><b>${esc(k)}</b><span>${esc(v)}</span></span>`
const clipped=x=>`<span class="cut">${esc(x||'—')}</span>`
export function formatted(r,k,compact=false){
 if(k==='hours'&&r.hours){
  const times=schedule(r.hours)
  return times?`<div class="tags timeTags">${times.map(tag).join('')}</div>`:`<span class="rawFlag">Testo fonte</span>${clipped(r.hours)}`
 }
 if(['contacts','phone','site','email'].includes(k)){
  const items=(k==='contacts'?['phone','email','site']:[k]).flatMap(type=>(r[type]||[]).map(x=>contact(type,x)))
  if(items.length)return `<div class="tags">${(compact?items.slice(0,2):items).map(tag).join('')}${compact&&items.length>2?'<small>+'+(items.length-2)+(items.length===3?' contatto':' contatti')+'</small>':''}</div>`
 }
 return clipped(valueText(r[k]))
}

const short={duplicate:'Simili',classify:'Tipo',geo:'Luogo',delivery:'Accesso',evidence:'Offerta',source:'Fonte',later:'Dopo',ready:'Pronta',pending:'Attesa'}
const eye=`<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="M2 12Q12 -3 22 12Q12 27 2 12Z"/><circle cx="12" cy="12" r="3"/></svg>`
export function drawGrid({g,visible,raw,p,u,groups,labels,names,decorated,lookup,save,remember}){
 hideTip()
 if(!visible.length){
  g.innerHTML='<div class="empty"><h3>Nessuna riga con questi filtri</h3><button data-action="group:all" class="plain">Mostra tutte</button></div>'
  return
 }
 const original=u.tab==='raw',flat=u.tab==='work'
 const cols=original?[...new Set(raw.flatMap(r=>Object.keys(r)))].map(k=>[k,k]):flat?Object.entries(labels).slice(1,13).map(([k,l])=>[l,k]):null
 const expanded=!cols&&u.open.length>0,span=expanded?2:1,fields=[],defs=[]
 const widths=u.widths??={}
 function handle(id,label,base,min=76){
  const i=defs.length
  defs.push({id,min,base,width:Math.max(min,Math.min(900,Number(widths[id])||base))})
  return `<span tabindex="0" role="separator" aria-orientation="vertical" aria-label="Ridimensiona ${esc(label)}" title="Trascina per ridimensionare · doppio clic per adattare" data-col="${i}" class="grip"></span>`
 }
 const state=handle('state','Stato',63,44)
 const name=handle(original?'original':'name',original?'Riga originale':'Nome servizio',original?100:(innerWidth<=650?119:186),99)
 const add=(l,k,group='')=>{
  fields.push(k)
  return handle([u.tab,group,k].join('/'),l,({addressLine:168,terms:152,hours:170,contacts:194,phone:158,access:175,number:84,row:85})[k]||202)
 }
 let sub=''
 const flagged={geo:['addressLine','geo','street'],classify:['terms','labels'],delivery:['access','modeLabel'],evidence:['description','kind']}
 const profiles=new Map()
 if(!cols)for(const [,key] of groups){
  const n=visible.filter(r=>flagged[r.state]?.includes(key)).length
  if(n)profiles.set(key,'<span class="quality">'+n+' da verificare</span>')
 }
 const heads=cols?cols.map(([l,k])=>`<th data-tool-column="${esc(k)}">${clipped(l)}${add(l,k)}</th>`).join(''):groups.map(([label,compact,list],i)=>{
  let open=u.open.includes(i)
  if(open)sub+=list.map(([l,k])=>`<th data-tool-column="${esc(k)}">${clipped(l)}${add(l,k,label)}</th>`).join('')
  return `<th data-tool-column="${esc(compact)}" class="${open?'group':''}" rowspan="${open?1:span}" colspan="${open?list.length:1}"><button data-action="expand:${i}" aria-expanded="${open}">${clipped(label+(open?'  −':'  ＋'))}${open?'':profiles.get(compact)||''}</button>${open?'':add(label,compact)}</th>`
 }).join('')
 const selected=new Set(visible.map(r=>r.key))
 const blocks=cols?visible.map(r=>[r]):clusters(visible,lookup)
 const body=blocks.map(members=>{
  const first=members[0],pair=members.length>1
  const difference=new Set(members.flatMap(r=>Object.values(r.peers||{}).flatMap(peer=>peer.conflicts)))
  const diff=k=>({contacts:['phone','site','email'],addressLine:['street','number','city','place'],categories:['terms'],modeLabel:['modeLabel','mode']}[k]||[k]).some(x=>difference.has(x))
  const bar=pair?`<tr class="pairBar"><td colspan="${fields.length+3}"><div><strong>${members.length===2?'Possibile doppione':members.length+' schede simili'}</strong><button class="pairLink" data-action="merge:${first.row}">${members.length===2?'Confronta':'Scegli una coppia'}</button><small>${difference.size===1?'1 campo diverso':difference.size+' campi diversi'}</small></div></td></tr>`:''
  return bar+members.map((r,i)=>{
   const {prep,index}=lookup.get(r.key),guest=!selected.has(r.key)
   const v=original?raw[r.row-1]:decorated(r,prep)
   const title=original?'Riga '+r.row:r.name||r.organization||'Riga '+r.row
   const ref=(prep!==p?prep.source+' · ':'')+r.row
   const open=`<button class="peek" aria-label="Apri scheda ${esc(ref)}" title="Apri scheda" data-action="peek:${index},${r.row}">${eye}</button>`
   return `<tr ${guest?'data-guest="'+index+','+r.row+'"':'data-row="'+r.row+'"'} class="${!guest&&r.row===u.detail?'focus ':''}${pair?'related ':''}${guest?'guest':''}">
    <td class="fixed check">${guest?'':`<input aria-label="Seleziona riga ${r.row}" type="checkbox" value="${r.row}">`}</td>
    <td class="fixed state"><span class="badge ${r.state}" title="${esc(names[r.state]+' · '+r.why)}">${r.sharedWith?'Fonte':short[r.state]}</span>${r.question?'<small class="followUp">Da chiedere</small>':''}${pair?`<small>${String.fromCharCode(65+i)} · ${r.row}</small>`:''}</td>
    <td class="fixed name ${pair&&diff('name')?'diff':''}">${open}${clipped(title)}${original?'':`<small class="cut">${esc(r.name?r.organization:r.why)}</small>`}${guest?`<small class="guestRef cut">${esc(prep.source)} · Riga ${r.row}</small>`:''}</td>
    ${fields.map(k=>`<td data-field="${esc(k)}" class="${pair&&diff(k)?'diff':''} ${!original&&!guest&&flagged[r.state]?.includes(k)?'attention':''}">${original?clipped(cellText(v[k])):k==='addressLine'&&pair&&difference.has('place')?clipped(v.place)+'<small class="cut">'+esc(v.addressLine)+'</small>':formatted(v,k,true)}</td>`).join('')}</tr>`
  }).join('')
 }).join('')
 g.innerHTML=`<table><colgroup><col style="width:34px">${defs.map(d=>`<col style="width:${d.width}px">`).join('')}</colgroup><thead><tr><th class="fixed check" rowspan="${span}"><input type="checkbox" aria-label="Seleziona righe visibili" id="all"></th><th class="fixed state" rowspan="${span}">Stato${state}</th><th class="fixed name" ${original?'':'data-tool-column="name"'} rowspan="${span}">${clipped(original?'Riga':'Nome servizio')}${name}</th>${heads}</tr>${expanded?'<tr>'+sub+'</tr>':''}</thead><tbody>${body}</tbody></table>`
 const table=g.querySelector('table')
 function size(){
  table.style.width=defs.reduce((n,d)=>n+d.width,34)+'px'
  table.style.setProperty('--pin',34+defs[0].width+'px')
  table.classList.toggle('release',34+defs[0].width+defs[1].width>g.clientWidth*.68)
 }
 size()
 g.scrollTop=u.y;g.scrollLeft=u.x;g.onscroll=()=>{hideTip();remember()}
 table.querySelectorAll('.grip').forEach(handle=>{
  const index=+handle.dataset.col,d=defs[index]
  const set=w=>{
   d.width=Math.min(900,Math.max(d.min,Math.round(w)))
   widths[d.id]=d.width
   table.querySelectorAll('col')[index+1].style.width=d.width+'px'
   size()
   handle.setAttribute('aria-valuenow',d.width)
  }
  handle.setAttribute('aria-valuenow',d.width)
  handle.onpointerdown=e=>{
   if(e.button!==0)return
   hideTip();handle.setPointerCapture(e.pointerId)
   const start=e.clientX,initial=d.width
   handle.onpointermove=ev=>set(initial+ev.clientX-start)
   handle.onlostpointercapture=()=>{handle.onpointermove=null;save()}
  }
  handle.ondblclick=()=>{
   const measure=document.createElement('canvas')
   let w=d.min
   for(const tr of table.tBodies[0].rows){
    const cell=tr.cells[index+1]
    if(!cell)continue
    for(const el of cell.querySelectorAll('.cut,.valueTag')){
     const ctx=measure.getContext('2d')
     ctx.font=getComputedStyle(el).font
     const natural=Math.max(...el.textContent.split('\n').map(line=>ctx.measureText(line).width))
     w=Math.max(w,Math.ceil(natural)+24+(index===1?25:el.matches('.valueTag')?20:0))
    }
   }
   set(Math.max(d.base,Math.min(560,w)));save()
  }
  handle.onkeydown=e=>{
   if(!['ArrowLeft','ArrowRight','Home'].includes(e.key))return
   e.preventDefault();set(e.key==='Home'?d.base:d.width+(e.key==='ArrowRight'?12:-12));save()
  }
 })
}
let tip,delay
export function hideTip(){
 clearTimeout(delay)
 tip?.remove();tip=null
}
function showTip(el){
 hideTip()
 const cell=el.closest('.grid td,.grid th')
 if(!cell||el.closest('button.peek,.grip')||![...cell.querySelectorAll('.cut,.badge,.valueTag span')].some(x=>x.scrollWidth>x.clientWidth+1||x.scrollHeight>x.clientHeight+1))return
 delay=setTimeout(()=>{
  if(!cell.isConnected)return
  tip=document.createElement('div')
  tip.className='fullText';tip.role='tooltip'
  tip.textContent=cell.querySelector('.badge')?.title||[...cell.querySelectorAll('.cut,.rawFlag,.valueTag')].map(x=>x.textContent).join('\n')
  document.body.append(tip)
  const rect=cell.getBoundingClientRect()
  tip.style.left=Math.max(8,Math.min(innerWidth-tip.offsetWidth-8,rect.left))+'px'
  tip.style.top=Math.max(8,rect.bottom+tip.offsetHeight+6<innerHeight?rect.bottom+5:rect.top-tip.offsetHeight-5)+'px'
 },230)
}
document.addEventListener('mouseover',e=>{if(!e.target.closest('.fullText'))showTip(e.target)})
document.addEventListener('mouseout',e=>{if(e.target.closest('.grid td,.grid th,.fullText')){clearTimeout(delay);if(tip)delay=setTimeout(hideTip,160)}})
document.addEventListener('focusin',e=>showTip(e.target))
document.addEventListener('keydown',e=>{if(e.key==='Escape')hideTip()})
document.addEventListener('pointerdown',e=>{if(!e.target.closest('.fullText'))hideTip()})
