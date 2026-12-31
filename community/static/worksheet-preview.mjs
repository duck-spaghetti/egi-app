/** Keep a private Map-style card alongside the active worksheet row. */
import {previewService,servicePreviewHTML} from './document-form.mjs'
import {guarded} from './document-table.mjs'
import {bindSections} from './service-card.mjs'

export function floatingPreview(options,root,state){
 const panel=document.createElement('aside')
 panel.className='worksheet-floating-preview'
 panel.setAttribute('aria-label','Anteprima sul foglio')
 panel.hidden=true
 panel.innerHTML=`<div class="worksheet-floating-controls" role="group" aria-label="Tieni scheda">
  <button type="button" data-move aria-label="Sposta anteprima" title="Sposta anteprima (anche con le frecce)">⠿</button>
  <div class="worksheet-floating-caption"><strong data-title aria-live="polite"></strong><small data-state></small></div>
  <button type="button" data-minimize aria-label="Minimizza anteprima" title="Minimizza anteprima">−</button>
  <button type="button" data-expand aria-label="Apri anteprima a finestra" title="Apri anteprima a finestra">↗</button>
  <button type="button" data-close aria-label="Chiudi anteprima sul foglio" title="Chiudi anteprima sul foglio">×</button>
 </div>
 <div class="worksheet-floating-body">
  <div class="worksheet-preview-scroll" tabindex="0" role="region" aria-label="Contenuto scheda sul foglio"></div>
  <button type="button" data-details aria-expanded="false">Mostra dettagli ↓</button>
  <button type="button" data-resize aria-label="Ridimensiona anteprima" title="Ridimensiona anteprima (anche con le frecce)">◢</button>
 </div><small class="worksheet-min-label" hidden></small>`
 root.append(panel)
 const controls=panel.querySelector('.worksheet-floating-controls')
 const caption=controls.querySelector('.worksheet-floating-caption')
 const miniLabel=panel.querySelector('.worksheet-min-label')
 const body=panel.querySelector('.worksheet-floating-body')
 const scroll=panel.querySelector('.worksheet-preview-scroll')
 const title=panel.querySelector('[data-title]')
 const summary=panel.querySelector('[data-state]')
 const move=panel.querySelector('[data-move]')
 const minimize=panel.querySelector('[data-minimize]')
 const expand=panel.querySelector('[data-expand]')
 const closeButton=panel.querySelector('[data-close]')
 const details=panel.querySelector('[data-details]')
 const resize=panel.querySelector('[data-resize]')
 let current,request=0,drag,resizeStart

 function place(x,y){
  const {width,height}=panel.getBoundingClientRect()
  state.x=Math.round(Math.max(8,Math.min(x,innerWidth-width-8)))
  state.y=Math.round(Math.max(8,Math.min(y,innerHeight-height-8)))
  panel.style.setProperty('--preview-x',state.x+'px')
  panel.style.setProperty('--preview-y',state.y+'px')
 }

 function updateSize(){
  panel.classList.toggle('is-minimized',state.minimized)
  panel.classList.toggle('is-compact',!state.expanded)
  body.hidden=caption.hidden=state.minimized
  miniLabel.hidden=!state.minimized
  const label=state.minimized?'Ripristina riquadro':'Minimizza anteprima'
  minimize.setAttribute('aria-label',label)
  minimize.setAttribute('aria-expanded',String(!state.minimized))
  minimize.title=label
  minimize.textContent=state.minimized?'+':'−'
  details.setAttribute('aria-expanded',String(state.expanded))
  details.textContent=state.expanded?'Riduci dettagli ↑':'Mostra dettagli ↓'
  if(state.x!==undefined)place(state.x,state.y)
 }

 function setExpanded(expanded){
  state.expanded=expanded
  if(!expanded)scroll.scrollTop=0
  updateSize()
 }
 state.expanded??=false
 if(state.width)panel.style.setProperty('--preview-width',state.width+'px')
 if(state.height)panel.style.setProperty('--preview-height',state.height+'px')
 function size(width,height){
  state.width=Math.round(Math.max(290,Math.min(width,innerWidth-16)))
  state.height=Math.round(Math.max(210,Math.min(height,innerHeight-16)))
  panel.style.setProperty('--preview-width',state.width+'px')
  panel.style.setProperty('--preview-height',state.height+'px')
  setExpanded(true)
 }
 details.onclick=()=>setExpanded(!state.expanded)
 scroll.addEventListener('wheel',event=>{
  if(!state.expanded&&event.deltaY>0)setExpanded(true)
 },{passive:true})
 scroll.addEventListener('scroll',()=>{
  if(!state.expanded&&scroll.scrollTop>0)setExpanded(true)
 })

 async function show(row,html){
  if(!row||current?.version===row.version&&current?.item_id===row.item_id&&!panel.hidden)return
  const ticket=++request
  current=row
  state.item=row.item_id
  title.textContent=row.name||'Riga '+row.row
  miniLabel.textContent=title.textContent
  miniLabel.title=title.textContent
  summary.textContent='Riga '+row.row+' · '+(row.status==='ready'?'Pronta':'Da verificare')
  panel.hidden=false
  updateSize()
  scroll.onscroll=null
  scroll.textContent='Caricamento…'
  try{
   const card=html??await servicePreviewHTML(options,row,await options.interview?.rule)
   if(ticket!==request||!panel.isConnected)return
   scroll.innerHTML=card
   bindSections(scroll)
  }catch(error){
   if(ticket!==request||!panel.isConnected)return
   scroll.textContent=error.message
   current=null
  }
 }

 function close(){
  request++
  panel.hidden=true
  scroll.onscroll=null
  scroll.replaceChildren()
  state.item=null
  current=null
 }

 function focusRow(row){
  root.querySelector(`tr[data-row="${row?.row}"] .peek`)?.focus({preventScroll:true})
 }

 function openModal(row){
  return previewService(options,row,(selected,html)=>{
   options.dialog.close()
   state.minimized=false
   void show(selected,html)
   move.focus()
  })
 }

 controls.onpointerdown=event=>{
  if(event.button!==0||event.target.closest('button:not([data-move])'))return
  const bounds=panel.getBoundingClientRect()
  drag={x:event.clientX-bounds.left,y:event.clientY-bounds.top}
  controls.setPointerCapture(event.pointerId)
 }
 controls.onpointermove=event=>{
  if(drag)place(event.clientX-drag.x,event.clientY-drag.y)
 }
 controls.onlostpointercapture=()=>{drag=null}
 const steps={ArrowLeft:[-16,0],ArrowRight:[16,0],ArrowUp:[0,-16],ArrowDown:[0,16]}
 move.onkeydown=event=>{
  const step=steps[event.key]
  if(!step)return
  event.preventDefault()
  const bounds=panel.getBoundingClientRect()
  place(bounds.left+step[0],bounds.top+step[1])
 }
 resize.onpointerdown=event=>{
  if(event.button!==0)return
  const {width,height}=panel.getBoundingClientRect()
  resizeStart={x:event.clientX,y:event.clientY,width,height}
  resize.setPointerCapture(event.pointerId)
 }
 resize.onpointermove=event=>{
  if(!resizeStart)return
  const {x,y,width,height}=resizeStart
  size(width+event.clientX-x,height+event.clientY-y)
 }
 resize.onlostpointercapture=()=>{resizeStart=null}
 resize.onkeydown=event=>{
  const step=steps[event.key]
  if(!step)return
  event.preventDefault()
  const {width,height}=panel.getBoundingClientRect()
  size(width+step[0],height+step[1])
 }
 minimize.onclick=()=>{state.minimized=!state.minimized;updateSize()}
 closeButton.onclick=()=>{
  const row=current
  close()
  focusRow(row)
 }
 expand.onclick=guarded(options,async()=>{
  const row=current
  if(!row)return
  await openModal(row)
  close()
 })
 return {show,openModal,isOpen:()=>!panel.hidden}
}
