import {createPresentation} from '/shared/js/features/services/presentation.js?v=22.6'
import {escapeHtml as esc} from '/shared/js/format.js'

const view=createPresentation({
 snapshot:()=>({lang:'it',categories:[],userLoc:null}),
 context:{profile:{timezone:'Europe/Rome'},localCatalogue:{mode:'trial'}},
 translate:(key,params,fallback)=>key==='map.evidence.introduction'
  ?'Orari e disponibilità sono indicazioni della fonte. Verifica con il servizio.'
  :fallback
})
function arrive(poi,c){
 const mode=poi.onsite?'Come arrivare':'Modalità'
 const place=poi.onsite&&c.place?`<strong>${esc(c.place)}</strong><br>`:''
 const stops=poi.onsite&&c.point?c.near?.stops||[]:[]
 const transport=stops.length?`<h4>Fermate vicine</h4>${stops.map(s=>`<div class="stopRow"><b>${esc(s.name)}</b><span>${esc(s.metres)} m</span><small>${esc(s.lines.join(' · '))}</small></div>`).join('')}<small>Roma Mobilità · Distanze in linea d’aria</small>`:''
 const note=poi.onsite&&c.geo?`<p class="geoNote">${esc(c.geo)}</p>`:''
 return `<section class="service-section" id="sec-arrivare"><h3>${mode}</h3><p>${place}${esc(poi.address)}</p>${note}${transport}</section>`
}
// Use Map's section renderers in both dialogs and inline panels.
export function renderServiceCard(poi,c,{review='',contexts='',labels='',now=new Date()}={}){
 const header=view.renderServiceHeader(poi,{now})
 const base=view.renderInfoSection(poi)
 const info=(review?base.replace('<p>La fonte non fornisce altre informazioni.</p>',''):base).replace('</section>',()=>review+contexts+'</section>')
 const anchors=view.renderServiceAnchors(poi).replace('Come arrivare',poi.onsite?'Come arrivare':'Modalità')
 const sources=!poi.raw.sources.length&&!labels?'':view.renderSourcesSection(poi).replace('</section>',()=>labels+'</section>')
 return `<article class="nativeService">${header}<div class="service-anchors" role="navigation" aria-label="Sezioni della scheda">${anchors}</div>
 <div class="cardBody">${info}${view.renderHoursSection(poi,now)}${view.renderContactsSection(poi)}${arrive(poi,c)}${sources}</div></article>`
}

export function bindSections(scroll){
 const card=scroll.querySelector('.nativeService')
 const nav=card.querySelector('.service-anchors')
 const buttons=[...nav.querySelectorAll('button')]
 const sections=buttons.map(b=>card.querySelector('#sec-'+b.dataset.jump))
 const mark=index=>buttons.forEach((b,i)=>{
  b.classList.toggle('on',i===index)
  if(i===index)b.setAttribute('aria-current','location')
  else b.removeAttribute('aria-current')
 })
 const offset=()=>scroll.getBoundingClientRect().top+(scroll.querySelector('.previewBar')?.offsetHeight||0)+nav.offsetHeight
 let target=null
 const sync=()=>{
  const idx=sections.findLastIndex(s=>s.getBoundingClientRect().top<=offset()+12)
  const bottom=scroll.scrollTop>0&&scroll.scrollTop+scroll.clientHeight>=scroll.scrollHeight-2
  if(bottom&&target!==null)return mark(target)
  target=null
  mark(bottom?buttons.length-1:Math.max(idx,0))
 }
 scroll.onscroll=sync
 for(const button of card.querySelectorAll('[data-jump]'))button.onclick=()=>{
  const idx=buttons.findIndex(b=>b.dataset.jump===button.dataset.jump)
  target=idx
  scroll.scrollTop+=sections[idx].getBoundingClientRect().top-offset()
  mark(idx)
 }
 scroll.scrollTop=0
 mark(0)
}

// Optional trusted markup, keyed by service field. Missing values still accept proposals.
export function attachFields(container,blocks){
 const card=container.querySelector('.nativeService')
 const targets={name:'.service-title',address:'.service-where',organization:'.service-summary',
  schedules:'#sec-orari',contacts:'#sec-contatti',phones:'#sec-contatti',
  lat:'#sec-arrivare',lng:'#sec-arrivare',access:'[data-map-field-group="conditions"]'}
 for(const [key,html] of Object.entries(blocks)){
  const target=card.querySelector(targets[key]||`[data-map-field-group="${key}"]`)
  if(!target||target.matches('section')){
   (target||card.querySelector('#sec-info')).insertAdjacentHTML('beforeend',html)
  }else{
   const end=target.matches('h4')?target.nextElementSibling:target
   ;(end||target).insertAdjacentHTML('afterend',html)
  }
 }
}
